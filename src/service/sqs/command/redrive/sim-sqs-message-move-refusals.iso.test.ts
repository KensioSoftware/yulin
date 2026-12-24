import {
  CancelMessageMoveTaskCommand,
  CreateQueueCommand,
  ListMessageMoveTasksCommand,
  StartMessageMoveTaskCommand,
  type StartMessageMoveTaskCommandInput,
} from "@aws-sdk/client-sqs";
import { CreateUserCommand, PutUserPolicyCommand } from "@aws-sdk/client-iam";
import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  sendAndGiveUpOn,
  simAwsWithDeadLetterQueue,
} from "../../../../../test/sqs/queue-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";

describe("SQS message move task refusals", () => {
  const refusedStart = async (
    simAws: SimAws,
    input: Partial<StartMessageMoveTaskCommandInput>,
    caller?: SimAwsCaller,
  ): Promise<Error> =>
    await assertThrowsErrorAsync(async () => {
      await simAws
        .sqs()
        .startMessageMoveTask(
          new StartMessageMoveTaskCommand({ SourceArn: undefined, ...input }),
          caller === undefined ? undefined : { caller },
        );
    });

  const operatorAllowed = async (
    simAws: SimAws,
    actions: readonly string[],
    resource: string,
  ): Promise<SimAwsCaller> => {
    const created = await simAws
      .iam()
      .createUser(new CreateUserCommand({ UserName: "operator" }));
    await simAws.iam().putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "operator",
        PolicyName: "Redrive",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: actions, Resource: resource },
        }),
      }),
    );

    return { kind: "arn", arn: created.User.Arn };
  };

  it("refuses a source that is not a dead-letter queue", async () => {
    // Given a queue that has a dead-letter queue and is not one itself.
    const { simAws } = await simAwsWithDeadLetterQueue(1);
    const queueArn = simAws.sqs().findQueue("orders")?.arn.value;

    // When its messages are asked to be moved.
    const error = await refusedStart(simAws, { SourceArn: queueArn });

    // Then it is refused.
    assertIdentical(error.name, "InvalidParameterValue");
    assertStringIncludes(error.message, "Dead Letter Queue");
  });

  it("refuses a request naming no source or one that does not exist", async () => {
    // Given a simulated AWS without the queue a request names.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);

    // When the source is left out, and when it names no queue.
    const missing = await refusedStart(simAws, {});
    const unknown = await refusedStart(simAws, {
      SourceArn: `${deadLetterQueueArn}-other`,
    });

    // Then each is refused under its own name.
    assertIdentical(missing.name, "MissingParameter");
    assertIdentical(unknown.name, "ResourceNotFoundException");
  });

  it("refuses a destination the messages cannot go to", async () => {
    // Given a dead-letter queue and a FIFO queue.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);
    await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "repair.fifo",
        Attributes: { FifoQueue: "true" },
      }),
    );

    // When a task names no queue, the source itself, or the other type.
    const unknown = await refusedStart(simAws, {
      SourceArn: deadLetterQueueArn,
      DestinationArn: `${deadLetterQueueArn}-other`,
    });
    const itself = await refusedStart(simAws, {
      SourceArn: deadLetterQueueArn,
      DestinationArn: deadLetterQueueArn,
    });
    const otherType = await refusedStart(simAws, {
      SourceArn: deadLetterQueueArn,
      DestinationArn: simAws.sqs().findQueue("repair.fifo")?.arn.value,
    });

    // Then none of them starts.
    assertIdentical(unknown.name, "ResourceNotFoundException");
    assertIdentical(itself.name, "InvalidParameterValue");
    assertIdentical(otherType.name, "InvalidParameterValue");
  });

  it("refuses a rate above five hundred messages a second", async () => {
    // Given a dead-letter queue.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);

    // When a task asks for a higher rate than SQS allows.
    const error = await refusedStart(simAws, {
      SourceArn: deadLetterQueueArn,
      MaxNumberOfMessagesPerSecond: 501,
    });

    // Then it is refused.
    assertStringIncludes(error.message, "MaxNumberOfMessagesPerSecond");
  });

  it("refuses a second task while one is running", async () => {
    // Given a task with messages left to move.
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

    // When another is started on the same queue.
    const error = await refusedStart(simAws, { SourceArn: deadLetterQueueArn });

    // Then it is refused.
    assertIdentical(error.name, "UnsupportedOperation");
  });

  it("refuses to cancel a task that is not running", async () => {
    // Given a task that has finished.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);
    const cancel = async (TaskHandle: string | undefined): Promise<Error> =>
      await assertThrowsErrorAsync(async () => {
        await simAws
          .sqs()
          .cancelMessageMoveTask(
            new CancelMessageMoveTaskCommand({ TaskHandle }),
          );
      });
    const started = await simAws
      .sqs()
      .startMessageMoveTask(
        new StartMessageMoveTaskCommand({ SourceArn: deadLetterQueueArn }),
      );
    await simAws.backgroundTasksComplete();
    const encoded = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString("base64");

    // When it is cancelled, and when handles naming no task are.
    const finished = await cancel(started.TaskHandle);
    const unknown = await cancel(encoded({ sourceArn: deadLetterQueueArn }));
    const malformed = await cancel("not-a-handle");
    const incomplete = await cancel(encoded({ taskId: "1" }));
    const missing = await cancel(undefined);

    // Then each is refused for its own reason.
    assertStringIncludes(finished.message, "Only active tasks");
    assertIdentical(unknown.name, "ResourceNotFoundException");
    assertIdentical(malformed.name, "InvalidParameterValue");
    assertIdentical(incomplete.name, "InvalidParameterValue");
    assertIdentical(missing.name, "MissingParameter");
  });

  it("refuses to list more than ten tasks", async () => {
    // Given a dead-letter queue.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);

    // When eleven tasks are asked for.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sqs().listMessageMoveTasks(
        new ListMessageMoveTasksCommand({
          SourceArn: deadLetterQueueArn,
          MaxResults: 11,
        }),
      );
    });

    // Then it is refused.
    assertIdentical(error.name, "InvalidParameterValue");
  });

  it("requires permission to receive from the dead-letter queue", async () => {
    // Given a User allowed to start a task and nothing else.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);
    const caller = await operatorAllowed(
      simAws,
      ["sqs:StartMessageMoveTask"],
      "*",
    );

    // When the User starts one.
    const error = await refusedStart(
      simAws,
      { SourceArn: deadLetterQueueArn },
      caller,
    );

    // Then it is denied for the receive the task would make.
    assertIdentical(error.name, "AccessDenied");
    assertStringIncludes(error.message, "sqs:ReceiveMessage");
  });

  it("requires permission to send to where the messages go", async () => {
    // Given a User allowed everything on the dead-letter queue alone.
    const { simAws, deadLetterQueueArn } = await simAwsWithDeadLetterQueue(1);
    const caller = await operatorAllowed(simAws, ["sqs:*"], deadLetterQueueArn);

    // When the User redrives it to its source queue.
    const error = await refusedStart(
      simAws,
      { SourceArn: deadLetterQueueArn },
      caller,
    );

    // Then it is denied for the send to that queue.
    assertIdentical(error.name, "AccessDenied");
    assertStringIncludes(error.message, "sqs:SendMessage");
  });

  it("fails a running task whose caller loses permission to send", async () => {
    // Given a rate-limited task started by a User allowed to redrive.
    const { simAws, queueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(1);
    simAws.clock().freeze();
    await sendAndGiveUpOn(simAws, queueUrl, ["order-1", "order-2"]);
    const caller = await operatorAllowed(simAws, ["sqs:*"], "*");
    await simAws.sqs().startMessageMoveTask(
      new StartMessageMoveTaskCommand({
        SourceArn: deadLetterQueueArn,
        MaxNumberOfMessagesPerSecond: 1,
      }),
      { caller },
    );
    await simAws.backgroundTasksComplete();

    // When the User's policy stops covering the destination.
    await simAws.iam().putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "operator",
        PolicyName: "Redrive",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: "sqs:*", Resource: deadLetterQueueArn },
        }),
      }),
    );
    await simAws.clock().advanceBy({ seconds: 1 });

    // Then the task stops there.
    const listed = await simAws
      .sqs()
      .listMessageMoveTasks(
        new ListMessageMoveTasksCommand({ SourceArn: deadLetterQueueArn }),
      );

    assertIdentical(listed.Results?.[0]?.Status, "FAILED");
    assertIdentical(listed.Results[0].FailureReason, "AccessDenied");
    assertIdentical(listed.Results[0].ApproximateNumberOfMessagesMoved, 1);
  });
});
