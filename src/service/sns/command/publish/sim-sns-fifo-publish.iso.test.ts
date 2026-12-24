import { PublishCommand, SetTopicAttributesCommand } from "@aws-sdk/client-sns";
import {
  assertArrayLength,
  assertNonNullable,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSnsReceivedMessages } from "../../../../../test/sns/queue-fixture.js";
import { simSnsSubscribedQueue } from "../../../../../test/sns/subscription-fixture.js";
import { simAwsWithFifoTopic } from "../../../../../test/sns/topic-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimPublishCommandOutput } from "./publish.command.js";

describe("SNS publishing to a FIFO topic", () => {
  async function publish(
    simAws: SimAws,
    input: Partial<PublishCommand["input"]>,
  ): Promise<SimPublishCommandOutput> {
    return simAws.sns().publish(
      new PublishCommand({
        Message: "order-1",
        MessageGroupId: "customer-1",
        ...input,
      }),
    );
  }

  it("numbers messages in the order they were published", async () => {
    // Given a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When two messages are published to it.
    const first = await publish(simAws, {
      TopicArn: topicArn,
      MessageDeduplicationId: "a",
    });
    const second = await publish(simAws, {
      TopicArn: topicArn,
      MessageDeduplicationId: "b",
    });

    // Then the second has the later sequence number.
    assertNonNullable(first.SequenceNumber);
    assertNonNullable(second.SequenceNumber);
    assertTrue(BigInt(second.SequenceNumber) > BigInt(first.SequenceNumber));
  });

  it("accepts a duplicate within five minutes without delivering it", async () => {
    // Given a FIFO topic deduplicating by content, and a queue subscribed.
    const { simAws, topicArn } = await simAwsWithFifoTopic({
      ContentBasedDeduplication: "true",
    });
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );
    await publish(simAws, { TopicArn: topicArn });

    // When the same body is published again inside the window, and once more
    // after it.
    await simAws.clock().advanceBy({ minutes: 4 });
    await publish(simAws, { TopicArn: topicArn, MessageGroupId: "customer-2" });
    await simAws.clock().advanceBy({ minutes: 2 });
    await publish(simAws, { TopicArn: topicArn });

    // Then the queue received the first and the last.
    assertArrayLength(await simSnsReceivedMessages(simAws, queueUrl), 2);
  });

  it("deduplicates within a message group when the topic says so", async () => {
    // Given a FIFO topic whose deduplication ids are unique per group.
    const { simAws, topicArn } = await simAwsWithFifoTopic({
      FifoThroughputScope: "MessageGroup",
    });
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );

    // When one deduplication id is used in two groups, and twice in one.
    for (const MessageGroupId of ["customer-1", "customer-2", "customer-2"]) {
      // eslint-disable-next-line no-await-in-loop -- publishes are ordered.
      await publish(simAws, {
        TopicArn: topicArn,
        MessageGroupId,
        MessageDeduplicationId: "order-1",
      });
    }

    // Then each group's first message is delivered.
    assertArrayLength(await simSnsReceivedMessages(simAws, queueUrl), 2);
  });

  it("keeps the ids of one throughput scope apart from the other", async () => {
    // Given a topic wide deduplication id that reads like a group and an id.
    const { simAws, topicArn } = await simAwsWithFifoTopic();
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );
    await publish(simAws, {
      TopicArn: topicArn,
      MessageDeduplicationId: '["customer-2","order-1"]',
    });

    // When the scope becomes the message group, and that group publishes that
    // id.
    await simAws.sns().setTopicAttributes(
      new SetTopicAttributesCommand({
        TopicArn: topicArn,
        AttributeName: "FifoThroughputScope",
        AttributeValue: "MessageGroup",
      }),
    );
    await publish(simAws, {
      TopicArn: topicArn,
      MessageGroupId: "customer-2",
      MessageDeduplicationId: "order-1",
    });

    // Then both messages are delivered.
    assertArrayLength(await simSnsReceivedMessages(simAws, queueUrl), 2);
  });
});
