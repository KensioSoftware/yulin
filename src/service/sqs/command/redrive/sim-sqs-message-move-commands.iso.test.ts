import {
  CancelMessageMoveTaskCommand,
  CreateQueueCommand,
  DeleteQueueCommand,
  ListMessageMoveTasksCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertNotEqual,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  sendAndGiveUpOn,
  simAwsWithDeadLetterQueue,
  simAwsWithFifoQueue,
} from "../../../../../test/sqs/queue-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimSqsReceivedMessage } from "../message/receive.command.js";

describe("SQS message move tasks", () => {
  const receiveAll = async (
    simAws: SimAws,
    queueUrl: string,
  ): Promise<readonly SimSqsReceivedMessage[]> => {
    const received = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        MessageSystemAttributeNames: ["All"],
      }),
    );

    return received.Messages ?? [];
  };

  it("moves messages back to the queue they came from", async () => {
    // Given two messages on a dead-letter queue, given up on after one receive.
    const { simAws, queueUrl, deadLetterQueueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2"]);

    // When they are redriven with no destination named.
    await simAws
      .sqs()
      .startMessageMoveTask(
        new StartMessageMoveTaskCommand({ SourceArn: deadLetterQueueArn }),
      );
    await simAws.backgroundTasksComplete();

    // Then both are receivable on their original queue, and the dead-letter
    // queue is empty.
    const returned = await receiveAll(simAws, queueUrl);
    const left = await receiveAll(simAws, deadLetterQueueUrl);

    assertArrayEquals(
      returned.map((message) => message.Body),
      ["order-1", "order-2"],
    );
    assertArrayEmpty(left);
  });

  it("puts a message back as a new one", async () => {
    // Given a message on a dead-letter queue.
    const { simAws, queueUrl, deadLetterQueueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1"]);
    const [dead] = await receiveAll(simAws, deadLetterQueueUrl);
    await simAws.clock().advanceBy({ seconds: 31 });

    // When it is redriven.
    await simAws
      .sqs()
      .startMessageMoveTask(
        new StartMessageMoveTaskCommand({ SourceArn: deadLetterQueueArn }),
      );
    await simAws.backgroundTasksComplete();

    // Then it has a new id and its receives are counted from the start.
    const [returned] = await receiveAll(simAws, queueUrl);

    assertNonNullable(returned);
    assertNotEqual(returned.MessageId, dead?.MessageId);
    assertIdentical(returned.Attributes?.["ApproximateReceiveCount"], "1");
    assertUndefined(returned.Attributes["DeadLetterQueueSourceArn"]);
  });

  it("moves messages to the destination a task names", async () => {
    // Given a message on a dead-letter queue, and a third queue.
    const { simAws, queueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1"]);
    const repair = await simAws
      .sqs()
      .createQueue(new CreateQueueCommand({ QueueName: "orders-repair" }));
    const repairArn = simAws.sqs().findQueue("orders-repair")?.arn.value;

    // When it is redriven to that queue.
    await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        DestinationArn: repairArn,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then it is there, and the task reports what it did.
    const [moved] = await receiveAll(simAws, repair.QueueUrl ?? "");
    const listed = await simAws
      .sqs()
      .listMessageMoveTasks(
        new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
      );
    const [task] = listed.Results ?? [];

    assertIdentical(moved?.Body, "order-1");
    assertNonNullable(task);
    assertIdentical(task.Status, "COMPLETED");
    assertIdentical(task.DestinationArn, repairArn);
    assertIdentical(task.ApproximateNumberOfMessagesMoved, 1);
    assertIdentical(task.ApproximateNumberOfMessagesToMove, 1);
    assertUndefined(task.TaskHandle);
  });

  it("keeps to the rate a task asks for", async () => {
    // Given three messages on a dead-letter queue and a frozen clock.
    const { simAws, queueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    simAws.clock().freeze();
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2", "order-3"]);

    // When they are redriven at two messages a second.
    await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        MaxNumberOfMessagesPerSecond: 2,
      }),
    );
    await simAws.backgroundTasksComplete();
    const first = await receiveAll(simAws, queueUrl);
    await simAws.clock().advanceBy({ seconds: 1 });
    const second = await receiveAll(simAws, queueUrl);

    // Then two arrive at once and the third a second later.
    assertArrayLength(first, 2);
    assertArrayLength(second, 1);
  });

  it("stops a running task and leaves what it moved", async () => {
    // Given a task part way through three messages.
    const { simAws, queueUrl, deadLetterQueueArn, deadLetterQueueUrl } =
      await simAwsWithDeadLetterQueue(1);
    simAws.clock().freeze();
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2", "order-3"]);
    const started = await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        MaxNumberOfMessagesPerSecond: 1,
      }),
    );
    await simAws.backgroundTasksComplete();

    // When it is cancelled.
    const cancelled = await simAws
      .sqs()
      .cancelMessageMoveTask(
        new CancelMessageMoveTaskCommand({ TaskHandle: started.TaskHandle }),
      );
    await simAws.clock().advanceBy({ seconds: 5 });

    // Then one message moved, and the other two stay where they were.
    assertIdentical(cancelled.ApproximateNumberOfMessagesMoved, 1);
    assertArrayLength(await receiveAll(simAws, queueUrl), 1);
    assertArrayLength(await receiveAll(simAws, deadLetterQueueUrl), 2);
  });

  it("lists the latest tasks first", async () => {
    // Given two tasks that have each run on one dead-letter queue.
    const { simAws, queueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1"]);
    const start = async (rate: number): Promise<void> => {
      await simAws.sqs().startMessageMoveTask(
        new StartMessageMoveTaskCommand({
          SourceArn: deadLetterQueueArn,
          MaxNumberOfMessagesPerSecond: rate,
        }),
      );
      await simAws.backgroundTasksComplete();
    };
    await start(1);
    await start(2);

    // When they are listed with and without a number to list.
    const latest = await simAws
      .sqs()
      .listMessageMoveTasks(
        new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
      );
    const both = await simAws.sqs().listMessageMoveTasks(
      new ListMessageMoveTasksCommand({
        SourceArn: deadLetterQueueArn,
        MaxResults: 10,
      }),
    );

    // Then the default is the latest one alone.
    assertArrayEquals(
      (latest.Results ?? []).map((task) => task.MaxNumberOfMessagesPerSecond),
      [2],
    );
    assertArrayEquals(
      (both.Results ?? []).map((task) => task.MaxNumberOfMessagesPerSecond),
      [2, 1],
    );
  });

  it("fails a task on a message sent straight to the dead-letter queue", async () => {
    // Given a message that never came from another queue.
    const { simAws, deadLetterQueueArn, deadLetterQueueUrl } =
      await simAwsWithDeadLetterQueue(1);
    await simAws.sqs().sendMessage(
      new SendMessageCommand({
        QueueUrl: deadLetterQueueUrl,
        MessageBody: "stray",
      }),
    );

    // When the dead-letter queue is redriven to wherever its messages came
    // from.
    await simAws
      .sqs()
      .startMessageMoveTask(
        new StartMessageMoveTaskCommand({ SourceArn: deadLetterQueueArn }),
      );
    await simAws.backgroundTasksComplete();

    // Then the task fails and the message stays.
    const listed = await simAws
      .sqs()
      .listMessageMoveTasks(
        new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
      );

    assertIdentical(listed.Results?.[0]?.Status, "FAILED");
    assertIdentical(
      listed.Results[0].FailureReason,
      "CouldNotDetermineMessageSource",
    );
    assertArrayLength(await receiveAll(simAws, deadLetterQueueUrl), 1);
  });

  it("fails a task whose destination is deleted before it runs out", async () => {
    // Given a rate-limited task with one message left to move.
    const { simAws, queueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    simAws.clock().freeze();
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2"]);
    await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        MaxNumberOfMessagesPerSecond: 1,
      }),
    );
    await simAws.backgroundTasksComplete();

    // When the queue it moves messages to is deleted.
    await simAws
      .sqs()
      .deleteQueue(new DeleteQueueCommand({ QueueUrl: queueUrl }));
    await simAws.clock().advanceBy({ seconds: 1 });

    // Then the task reports what stopped it.
    const listed = await simAws
      .sqs()
      .listMessageMoveTasks(
        new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
      );

    assertIdentical(listed.Results?.[0]?.Status, "FAILED");
    assertIdentical(
      listed.Results[0].FailureReason,
      "AWS.SimpleQueueService.NonExistentQueue",
    );
  });

  it("stops moving messages once the dead-letter queue is deleted", async () => {
    // Given a rate-limited task that has moved one message of two.
    const { simAws, queueUrl, deadLetterQueueArn, deadLetterQueueUrl } =
      await simAwsWithDeadLetterQueue(1);
    simAws.clock().freeze();
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2"]);
    await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        MaxNumberOfMessagesPerSecond: 1,
      }),
    );
    await simAws.backgroundTasksComplete();

    // When the dead-letter queue is deleted and the next second comes.
    await simAws
      .sqs()
      .deleteQueue(new DeleteQueueCommand({ QueueUrl: deadLetterQueueUrl }));
    await simAws.clock().advanceBy({ seconds: 1 });

    // Then the second message went with the queue, and so did its tasks.
    const received = await receiveAll(simAws, queueUrl);
    const error = await assertThrowsErrorAsync(async () => {
      await simAws
        .sqs()
        .listMessageMoveTasks(
          new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
        );
    });

    assertArrayEquals(
      received.map(({ Body: body }) => body),
      ["order-1"],
    );
    assertIdentical(error.name, "ResourceNotFoundException");
  });

  it("keeps a FIFO message in its group", async () => {
    // Given a message of one group on a FIFO dead-letter queue.
    const simAws = new SimAws();
    await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "orders-dlq.fifo",
        Attributes: { FifoQueue: "true" },
      }),
    );
    const deadLetterTargetArn = simAws.sqs().findQueue("orders-dlq.fifo")
      ?.arn.value;
    const { queueUrl } = await simAwsWithFifoQueue(
      {
        RedrivePolicy: JSON.stringify({
          deadLetterTargetArn,
          maxReceiveCount: 1,
        }),
      },
      simAws,
    );
    await simAws.sqs().sendMessage(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: "order-1",
        MessageGroupId: "customer-7",
        MessageDeduplicationId: "order-1",
      }),
    );
    await receiveAll(simAws, queueUrl);
    await simAws.clock().advanceBy({ seconds: 31 });

    // When it is redriven.
    await simAws
      .sqs()
      .startMessageMoveTask(
        new StartMessageMoveTaskCommand({ SourceArn: deadLetterTargetArn }),
      );
    await simAws.backgroundTasksComplete();

    // Then it is back on the FIFO queue, in the same group.
    const [returned] = await receiveAll(simAws, queueUrl);

    assertIdentical(returned?.Body, "order-1");
    assertIdentical(returned.Attributes?.["MessageGroupId"], "customer-7");
  });
});
