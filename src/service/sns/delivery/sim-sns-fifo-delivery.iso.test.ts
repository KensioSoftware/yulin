import { PublishCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSnsReceivedMessages } from "../../../../test/sns/queue-fixture.js";
import { simSnsSubscribedQueue } from "../../../../test/sns/subscription-fixture.js";
import {
  simAwsWithFifoTopic,
  simAwsWithTopic,
} from "../../../../test/sns/topic-fixture.js";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";

describe("SNS delivery from a FIFO topic", () => {
  function envelopeOf(body = "{}"): Record<string, unknown> {
    return JSON.parse(body) as Record<string, unknown>;
  }

  it("delivers to a FIFO queue in order, group and all", async () => {
    // Given a FIFO queue subscribed to a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment.fifo",
      topicArn,
    );

    // When several messages are published to one group.
    const bodies = ["placed", "paid", "packed", "sent"];

    for (const body of bodies) {
      // eslint-disable-next-line no-await-in-loop -- publishes are ordered.
      await simAws.sns().publish(
        new PublishCommand({
          TopicArn: topicArn,
          Message: body,
          MessageGroupId: "order-1",
          MessageDeduplicationId: body,
        }),
      );
    }

    // Then the queue holds them in that order, each with the group and the
    // deduplication id it was published with.
    const received = await simSnsReceivedMessages(simAws, queueUrl);

    assertArrayEquals(
      received.map((message) => envelopeOf(message.Body)["Message"]),
      bodies,
    );
    assertObjectMatches(received[0]?.Attributes ?? {}, {
      MessageGroupId: "order-1",
      MessageDeduplicationId: "placed",
    });
  });

  it("puts the sequence number in the envelope", async () => {
    // Given a standard queue subscribed to a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );

    // When a message is published.
    const published = await simAws.sns().publish(
      new PublishCommand({
        TopicArn: topicArn,
        Message: "order-1",
        MessageGroupId: "customer-1",
        MessageDeduplicationId: "order-1",
      }),
    );

    // Then the envelope carries the number the publish answered with, and the
    // standard queue is told nothing about the group.
    const received = await simSnsReceivedMessages(simAws, queueUrl);

    assertNonNullable(published.SequenceNumber);
    assertArrayLength(received, 1);
    assertIdentical(
      envelopeOf(received[0].Body)["SequenceNumber"],
      published.SequenceNumber,
    );
    assertUndefined(received[0].Attributes?.["MessageGroupId"]);
  });

  it("forwards the group of a standard topic to a standard queue", async () => {
    // Given a standard queue subscribed to a standard topic.
    const { simAws, topicArn } = await simAwsWithTopic();
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );

    // When a message is published with a group, for fair queueing.
    await simAws.sns().publish(
      new PublishCommand({
        TopicArn: topicArn,
        Message: "order-1",
        MessageGroupId: "tenant-1",
      }),
    );

    // Then the queue holds the message under it.
    const received = await simSnsReceivedMessages(simAws, queueUrl);

    assertArrayLength(received, 1);
    assertIdentical(received[0].Attributes?.["MessageGroupId"], "tenant-1");
    assertUndefined(envelopeOf(received[0].Body)["SequenceNumber"]);
  });

  it("refuses a subscription a FIFO topic cannot deliver to", async () => {
    // Given a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When a function is subscribed to it.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sns().subscribe(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: "lambda",
          Endpoint: "arn:aws:lambda:us-east-1:888888888888:function:orders",
        }),
      );
    });

    // Then it is refused, since a FIFO topic delivers to queues only.
    assertInstanceOf(error, SimSnsInvalidParameterException);
    assertStringIncludes(error.message, "SQS queues only");
  });
});
