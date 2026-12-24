import { PublishCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import { ReceiveMessageCommand } from "@aws-sdk/client-sqs";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSnsAdmittingQueue } from "../../../../../test/sns/queue-fixture.js";
import { simSnsDeliveredMessage } from "../../../../../test/sns/subscription-fixture.js";
import { simAwsWithTopic } from "../../../../../test/sns/topic-fixture.js";

describe("SNS message attributes of a structured message", () => {
  it("filters on message attributes without delivering them", async () => {
    // Given one queue taking the envelope and one taking raw messages, each
    // filtering on an attribute.
    const { simAws, topicArn } = await simAwsWithTopic();
    const enveloped = await simSnsAdmittingQueue(simAws, "enveloped", topicArn);
    const raw = await simSnsAdmittingQueue(simAws, "raw", topicArn);

    for (const queue of [enveloped, raw]) {
      // eslint-disable-next-line no-await-in-loop -- two short requests.
      await simAws.sns().subscribe(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: "sqs",
          Endpoint: queue.queueArn,
          Attributes: {
            FilterPolicy: JSON.stringify({ tier: ["gold"] }),
            RawMessageDelivery: String(queue === raw),
          },
        }),
      );
    }

    // When a structured message carries the attribute.
    await simAws.sns().publish(
      new PublishCommand({
        TopicArn: topicArn,
        MessageStructure: "json",
        Message: JSON.stringify({ default: "order-1" }),
        MessageAttributes: {
          tier: { DataType: "String", StringValue: "gold" },
        },
      }),
    );

    // Then both queues receive the message, and neither is sent the attribute.
    const envelope = await simSnsDeliveredMessage(simAws, enveloped.queueUrl);
    const { Messages: rawMessages = [] } = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl: raw.queueUrl,
        MessageAttributeNames: ["All"],
      }),
    );

    assertNonNullable(envelope);
    assertUndefined(
      (JSON.parse(envelope) as Record<string, unknown>)["MessageAttributes"],
    );
    assertArrayLength(rawMessages, 1);
    assertIdentical(rawMessages[0].Body, "order-1");
    assertUndefined(rawMessages[0].MessageAttributes);
  });
});
