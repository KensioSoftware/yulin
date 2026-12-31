import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageBatchCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import { assertIdentical, assertUndefined } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  createMeasuredQueue,
  queueMetric,
  redriveAfterOneReceive,
  simAwsAtMetricsStart,
} from "../../../../test/sqs/queue-metrics-fixture.js";
import type { SimAws } from "../../aws/sim-aws.js";

describe("the AWS/SQS counts of what requests did to a queue", () => {
  async function counted(
    simAws: SimAws,
    metricName: string,
    queueName: string,
  ): Promise<number | undefined> {
    const datapoints = await queueMetric(simAws, metricName, {
      queueName,
      period: 86_400,
    });

    return datapoints.at(0)?.Sum;
  }

  it("counts the messages sent, received and deleted", async () => {
    // Given a queue sent one message on its own and two in a batch.
    const simAws = await simAwsAtMetricsStart();
    const QueueUrl = await createMeasuredQueue(simAws, "orders");

    await simAws
      .sqs()
      .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "one" }));
    await simAws.sqs().sendMessageBatch(
      new SendMessageBatchCommand({
        QueueUrl,
        Entries: [
          { Id: "two", MessageBody: "two" },
          { Id: "three", MessageBody: "three" },
        ],
      }),
    );

    // When a consumer takes all three and deletes one of them twice.
    const { Messages } = await simAws
      .sqs()
      .receiveMessage(
        new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10 }),
      );
    const deletion = new DeleteMessageCommand({
      QueueUrl,
      ReceiptHandle: Messages?.at(0)?.ReceiptHandle,
    });

    await simAws.sqs().deleteMessage(deletion);
    await simAws.sqs().deleteMessage(deletion);

    // Then the repeated delete counts again, as AWS documents.
    assertIdentical(await counted(simAws, "NumberOfMessagesSent", "orders"), 3);
    assertIdentical(
      await counted(simAws, "NumberOfMessagesReceived", "orders"),
      3,
    );
    assertIdentical(
      await counted(simAws, "NumberOfMessagesDeleted", "orders"),
      2,
    );
  });

  it("leaves out a send a FIFO queue drops as a duplicate", async () => {
    // Given a FIFO queue.
    const simAws = await simAwsAtMetricsStart();
    const QueueUrl = await createMeasuredQueue(simAws, "orders.fifo", {
      FifoQueue: "true",
    });
    const sending = new SendMessageCommand({
      QueueUrl,
      MessageBody: "order",
      MessageGroupId: "group",
      MessageDeduplicationId: "order-1",
    });

    // When the same message is sent twice.
    await simAws.sqs().sendMessage(sending);
    await simAws.sqs().sendMessage(sending);

    // Then the one added to the queue is the one counted.
    assertIdentical(
      await counted(simAws, "NumberOfMessagesSent", "orders.fifo"),
      1,
    );
  });

  it("leaves out a move to a dead-letter queue", async () => {
    // Given a message received the one time its redrive policy allows.
    const simAws = await simAwsAtMetricsStart();
    const deadLetter = await createMeasuredQueue(simAws, "orders-dlq");
    const QueueUrl = await createMeasuredQueue(
      simAws,
      "orders",
      redriveAfterOneReceive(simAws, "orders-dlq"),
    );

    await simAws
      .sqs()
      .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order" }));
    await simAws.sqs().receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

    // When it moves and is received from the dead-letter queue.
    await simAws.clock().advanceBy({ minutes: 1 });
    await simAws
      .sqs()
      .receiveMessage(new ReceiveMessageCommand({ QueueUrl: deadLetter }));

    // Then it was received there and never sent there.
    assertIdentical(
      await counted(simAws, "NumberOfMessagesReceived", "orders-dlq"),
      1,
    );
    assertUndefined(
      await counted(simAws, "NumberOfMessagesSent", "orders-dlq"),
    );
  });
});
