import {
  ReceiveMessageCommand,
  SendMessageBatchCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simAwsWithQueue } from "../../../../../test/sqs/queue-fixture.js";
import { SimSqsInvalidParameterValue } from "../../error/sim-sqs.error.js";
import { SimSqsBatchRequestTooLong } from "../../error/sim-sqs-limit.error.js";

const halfMebibyte = 524_288;

describe("SQS message size", () => {
  it("refuses a batch whose messages come to more than one mebibyte", async () => {
    // Given a queue.
    const { simAws, queueUrl } = await simAwsWithQueue();
    const batch = (bytes: number): SendMessageBatchCommand =>
      new SendMessageBatchCommand({
        QueueUrl: queueUrl,
        Entries: ["1", "2"].map((id) => ({
          Id: id,
          MessageBody: "x".repeat(bytes),
        })),
      });

    // When one batch fills the limit and another goes over it.
    const sent = await simAws.sqs().sendMessageBatch(batch(halfMebibyte));
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sqs().sendMessageBatch(batch(halfMebibyte + 1));
    });

    // Then the first is sent and the second is refused whole.
    assertArrayLength(sent.Successful ?? [], 2);
    assertInstanceOf(error, SimSqsBatchRequestTooLong);
    assertIdentical(error.name, "BatchRequestTooLong");

    const received = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
      }),
    );

    assertArrayLength(received.Messages ?? [], 2);
  });

  it("counts the message attributes towards the size", async () => {
    // Given a queue taking messages of up to a kibibyte.
    const { simAws, queueUrl } = await simAwsWithQueue({
      MaximumMessageSize: "1024",
    });

    // When a body that fits is sent with attributes that take it over.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sqs().sendMessage(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: "x".repeat(1000),
          MessageAttributes: {
            source: { DataType: "String", StringValue: "web" },
            thumb: {
              DataType: "Binary",
              BinaryValue: new Uint8Array(100),
            },
          },
        }),
      );
    });

    // Then it is refused.
    assertInstanceOf(error, SimSqsInvalidParameterValue);
  });

  it("leaves an undefined message attribute out of the size", async () => {
    // Given a queue taking messages of up to a kibibyte.
    const { simAws, queueUrl } = await simAwsWithQueue({
      MaximumMessageSize: "1024",
    });

    // When a body of exactly that size is sent beside an undefined attribute.
    const sent = await simAws.sqs().sendMessage({
      input: {
        QueueUrl: queueUrl,
        MessageBody: "x".repeat(1024),
        MessageAttributes: { source: undefined },
      },
    });

    // Then it is sent.
    assertNonNullable(sent.MessageId);
  });
});
