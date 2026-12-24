import {
  ChangeMessageVisibilityBatchCommand,
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsWithFifoQueue,
  simAwsWithReceivedMessage,
} from "../../../../../test/sqs/queue-fixture.js";
import { SimSqsInvalidParameterValue } from "../../error/sim-sqs.error.js";
import type { SimAws } from "../../../aws/sim-aws.js";

describe("SQS ChangeMessageVisibilityBatch", () => {
  const refusedChange = async (
    simAws: SimAws,
    queueUrl: string,
    receiptHandle: string,
  ): Promise<Error> =>
    await assertThrowsErrorAsync(async () => {
      await simAws.sqs().changeMessageVisibility(
        new ChangeMessageVisibilityCommand({
          QueueUrl: queueUrl,
          ReceiptHandle: receiptHandle,
          VisibilityTimeout: 60,
        }),
      );
    });

  it("changes the entries it can and reports the rest", async () => {
    // Given one received message.
    const { simAws, queueUrl, receiptHandle } =
      await simAwsWithReceivedMessage();

    // When a batch releases it, along with a handle that is not one.
    const changed = await simAws.sqs().changeMessageVisibilityBatch(
      new ChangeMessageVisibilityBatchCommand({
        QueueUrl: queueUrl,
        Entries: [
          { Id: "good", ReceiptHandle: receiptHandle, VisibilityTimeout: 0 },
          { Id: "bad", ReceiptHandle: "nonsense", VisibilityTimeout: 0 },
        ],
      }),
    );

    // Then the first is receivable again and the second is reported.
    const again = await simAws
      .sqs()
      .receiveMessage(new ReceiveMessageCommand({ QueueUrl: queueUrl }));

    assertArrayEquals(
      (changed.Successful ?? []).map((entry) => entry.Id),
      ["good"],
    );
    assertArrayEquals(
      (changed.Failed ?? []).map((entry) => entry.Id),
      ["bad"],
    );
    assertIdentical(again.Messages?.[0]?.Body, "order-1");
  });

  it("refuses to change a message that has been deleted", async () => {
    // Given a received message that has since been deleted.
    const { simAws, queueUrl, receiptHandle } =
      await simAwsWithReceivedMessage();
    await simAws.sqs().deleteMessage(
      new DeleteMessageCommand({
        QueueUrl: queueUrl,
        ReceiptHandle: receiptHandle,
      }),
    );

    // When its visibility is changed.
    const error = await refusedChange(simAws, queueUrl, receiptHandle);

    // Then it is refused.
    assertInstanceOf(error, SimSqsInvalidParameterValue);
  });

  it("refuses an expired receipt handle on a FIFO queue", async () => {
    // Given a FIFO message received by one consumer, whose timeout lapsed, and
    // then by another.
    const { simAws, queueUrl } = await simAwsWithFifoQueue();
    await simAws.sqs().sendMessage(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: "order-1",
        MessageGroupId: "customer-7",
        MessageDeduplicationId: "order-1",
      }),
    );
    const receive = async (): Promise<string> => {
      const received = await simAws
        .sqs()
        .receiveMessage(new ReceiveMessageCommand({ QueueUrl: queueUrl }));
      const handle = received.Messages?.[0]?.ReceiptHandle;
      assertNonNullable(handle);

      return handle;
    };
    const first = await receive();
    await simAws.clock().advanceBy({ seconds: 31 });
    const second = await receive();

    // When the first consumer asks for more time.
    const error = await refusedChange(simAws, queueUrl, first);

    // Then it is refused, and the second consumer can still ask.
    assertInstanceOf(error, SimSqsInvalidParameterValue);
    await simAws.sqs().changeMessageVisibility(
      new ChangeMessageVisibilityCommand({
        QueueUrl: queueUrl,
        ReceiptHandle: second,
        VisibilityTimeout: 60,
      }),
    );
  });
});
