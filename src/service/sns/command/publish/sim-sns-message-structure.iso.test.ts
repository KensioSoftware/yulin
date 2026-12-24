import { PublishCommand } from "@aws-sdk/client-sns";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSnsSubscribedFunction } from "../../../../../test/sns/function-fixture.js";
import {
  simSnsDeliveredMessage,
  simSnsSubscribedQueue,
  simSnsTextedMessages,
  subscribePhoneNumber,
} from "../../../../../test/sns/subscription-fixture.js";
import { simAwsWithTopic } from "../../../../../test/sns/topic-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSnsInvalidParameterException } from "../../error/sim-sns.error.js";

describe("SNS publishing a message per protocol", () => {
  it("delivers each protocol the message written for it", async () => {
    // Given a topic with a queue, a function and a phone number subscribed.
    const { simAws, topicArn } = await simAwsWithTopic();
    const { queueUrl } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );
    const { events } = await simSnsSubscribedFunction(
      simAws,
      "audit",
      topicArn,
    );
    await subscribePhoneNumber(simAws, topicArn, "+15550100");

    // When a publish writes a message for two of the three.
    await simAws.sns().publish(
      new PublishCommand({
        TopicArn: topicArn,
        MessageStructure: "json",
        Message: JSON.stringify({
          default: "Order placed",
          sqs: '{"orderId":"order-1"}',
          sms: "Thanks!",
          lambda: 7,
          pigeon: "coo",
        }),
      }),
    );

    // Then the queue and the phone number get their own, and the function gets
    // the default, because its value was not a string.
    const body = await simSnsDeliveredMessage(simAws, queueUrl);
    const texts = await simSnsTextedMessages(simAws);

    assertIdentical(
      (JSON.parse(body ?? "{}") as { Message?: string }).Message,
      '{"orderId":"order-1"}',
    );
    assertArrayLength(texts, 1);
    assertIdentical(texts[0].message, "Thanks!");
    assertIdentical(events[0]?.Records[0]?.Sns["Message"], "Order placed");
  });

  it("texts the sms message of a publish to a phone number", async () => {
    // Given a publish straight to a phone number.
    const simAws = new SimAws();

    // When it writes a message per protocol.
    await simAws.sns().publish(
      new PublishCommand({
        PhoneNumber: "+15550100",
        MessageStructure: "json",
        Message: JSON.stringify({ default: "Order placed", sms: "Thanks!" }),
      }),
    );

    // Then the phone receives the one written for sms.
    assertIdentical(simAws.sns().sentSmsMessages()[0]?.message, "Thanks!");
  });

  it("takes a key repeated below the top level", async () => {
    // Given a message whose ignored value holds a key twice, beside text that
    // looks like another default.
    const simAws = new SimAws();

    // When it is published.
    await simAws.sns().publish(
      new PublishCommand({
        PhoneNumber: "+15550100",
        MessageStructure: "json",
        Message: String.raw`{"email":[{"a":1,"a":2}],"default":"\",\"default\":"}`,
      }),
    );

    // Then the default is sent as it was written.
    assertIdentical(simAws.sns().sentSmsMessages()[0]?.message, '","default":');
  });

  it("refuses a structured message real SNS would refuse", async () => {
    // Given a topic.
    const { simAws, topicArn } = await simAwsWithTopic();

    // When a message has no default, is not JSON, is not an object, asks for a
    // structure other than json, or names a protocol twice.
    const refusals = await Promise.all(
      [
        { Message: '{"sqs":"order-1"}', MessageStructure: "json" },
        { Message: "order-1", MessageStructure: "json" },
        { Message: '["order-1"]', MessageStructure: "json" },
        { Message: '{"default":"order-1"}', MessageStructure: "xml" },
        {
          Message: String.raw`{"default":"a","sqs":"b","\u0073qs":"c"}`,
          MessageStructure: "json",
        },
      ].map(async (input) =>
        assertThrowsErrorAsync(async () => {
          await simAws
            .sns()
            .publish(new PublishCommand({ TopicArn: topicArn, ...input }));
        }),
      ),
    );

    // Then each is refused.
    for (const error of refusals) {
      assertInstanceOf(error, SimSnsInvalidParameterException);
      assertStringIncludes(error.message, "Message Structure");
    }
  });
});
