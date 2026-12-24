import {
  CreateTopicCommand,
  GetTopicAttributesCommand,
  SetTopicAttributesCommand,
} from "@aws-sdk/client-sns";
import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simAwsWithFifoTopic,
  simAwsWithTopic,
} from "../../../../../test/sns/topic-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSnsInvalidParameterException } from "../../error/sim-sns.error.js";

describe("SNS FIFO topics", () => {
  async function creationRefusal(
    name: string,
    attributes: Record<string, string>,
  ): Promise<Error> {
    return assertThrowsErrorAsync(async () => {
      await new SimAws()
        .sns()
        .createTopic(
          new CreateTopicCommand({ Name: name, Attributes: attributes }),
        );
    });
  }

  it("reports the attributes only a FIFO topic has", async () => {
    // Given a FIFO topic that deduplicates by content.
    const { simAws, topicArn } = await simAwsWithFifoTopic({
      ContentBasedDeduplication: "true",
    });

    // When its attributes are read.
    const { Attributes: attributes } = await simAws
      .sns()
      .getTopicAttributes(
        new GetTopicAttributesCommand({ TopicArn: topicArn }),
      );

    // Then it is a FIFO topic whose deduplication ids are unique topic wide.
    assertStringIncludes(topicArn, ":orders.fifo");
    assertIdentical(attributes?.["FifoTopic"], "true");
    assertIdentical(attributes["ContentBasedDeduplication"], "true");
    assertIdentical(attributes["FifoThroughputScope"], "Topic");
  });

  it("reads capitalised booleans", async () => {
    // Given a request written the way the AWS Python example writes it.
    const { simAws, topicArn } = await simAwsWithFifoTopic({
      FifoTopic: "True",
      ContentBasedDeduplication: "False",
    });

    // When deduplication by content is turned on in the same style.
    await simAws.sns().setTopicAttributes(
      new SetTopicAttributesCommand({
        TopicArn: topicArn,
        AttributeName: "ContentBasedDeduplication",
        AttributeValue: "True",
      }),
    );

    // Then the FIFO topic deduplicates by content.
    const topic = simAws.sns().findTopic("orders.fifo");

    assertTrue(topic?.attributes.fifo?.contentBasedDeduplication);
  });

  it("changes the deduplication settings of a FIFO topic", async () => {
    // Given a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When its throughput scope is set.
    await simAws.sns().setTopicAttributes(
      new SetTopicAttributesCommand({
        TopicArn: topicArn,
        AttributeName: "FifoThroughputScope",
        AttributeValue: "MessageGroup",
      }),
    );

    // Then the topic holds it, and the setting it did not name is unchanged.
    const attributes = simAws.sns().findTopic("orders.fifo")?.attributes.fifo;

    assertIdentical(attributes?.throughputScope, "MessageGroup");
    assertFalse(attributes.contentBasedDeduplication);
  });

  it("creates a standard topic when FifoTopic is false", async () => {
    // Given a request stating the default, as a template often does.
    const { simAws, topicArn } = await simAwsWithTopic({
      FifoTopic: "false",
      ContentBasedDeduplication: "false",
    });

    // When the topic's attributes are read.
    const { Attributes: attributes } = await simAws
      .sns()
      .getTopicAttributes(
        new GetTopicAttributesCommand({ TopicArn: topicArn }),
      );

    // Then it is a standard topic, which reports no FIFO attribute.
    assertUndefined(attributes?.["FifoTopic"]);
    assertUndefined(attributes?.["ContentBasedDeduplication"]);
  });

  it("refuses attributes that disagree with the kind of topic", async () => {
    // Given requests real SNS refuses.
    // When each creates a topic.
    const refusals = await Promise.all([
      creationRefusal("orders", { FifoTopic: "true" }),
      creationRefusal("orders.fifo", { FifoTopic: "false" }),
      creationRefusal("orders.fifo", { FifoTopic: "yes" }),
      creationRefusal("orders", { ContentBasedDeduplication: "true" }),
      creationRefusal("orders", { FifoThroughputScope: "Topic" }),
      creationRefusal("orders.fifo", {
        FifoTopic: "true",
        FifoThroughputScope: "Queue",
      }),
    ]);

    // Then none of them does.
    for (const error of refusals) {
      assertInstanceOf(error, SimSnsInvalidParameterException);
    }
  });

  it("refuses to change a topic from one kind to the other", async () => {
    // Given a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When its FifoTopic attribute is set.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sns().setTopicAttributes(
        new SetTopicAttributesCommand({
          TopicArn: topicArn,
          AttributeName: "FifoTopic",
          AttributeValue: "false",
        }),
      );
    });

    // Then it is refused.
    assertInstanceOf(error, SimSnsInvalidParameterException);
    assertStringIncludes(error.message, "cannot be changed afterwards");
  });
});
