import { PublishBatchCommand, PublishCommand } from "@aws-sdk/client-sns";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simAwsWithFifoTopic,
  simAwsWithTopic,
} from "../../../../../test/sns/topic-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimSnsInvalidParameterException } from "../../error/sim-sns.error.js";

describe("SNS FIFO publish validation", () => {
  async function publishRefusal(
    simAws: SimAws,
    input: Partial<PublishCommand["input"]>,
  ): Promise<Error> {
    return assertThrowsErrorAsync(async () => {
      await simAws.sns().publish(
        new PublishCommand({
          Message: "order-1",
          MessageGroupId: "customer-1",
          ...input,
        }),
      );
    });
  }

  it("deduplicates within a batch, and fails an entry with no group", async () => {
    // Given a FIFO topic.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When a batch repeats a deduplication id and leaves a group out.
    const { Successful: successful = [], Failed: failed = [] } = await simAws
      .sns()
      .publishBatch(
        new PublishBatchCommand({
          TopicArn: topicArn,
          PublishBatchRequestEntries: [
            {
              Id: "first",
              Message: "order-1",
              MessageGroupId: "customer-1",
              MessageDeduplicationId: "order-1",
            },
            {
              Id: "repeat",
              Message: "order-1",
              MessageGroupId: "customer-1",
              MessageDeduplicationId: "order-1",
            },
            { Id: "no-group", Message: "order-2" },
          ],
        }),
      );

    // Then the repeat is accepted as the first message, and the entry with no
    // group fails on its own.
    assertArrayLength(successful, 2);
    assertIdentical(successful[0].SequenceNumber, successful[1].SequenceNumber);
    assertArrayLength(failed, 1);
    assertIdentical(failed[0].Id, "no-group");
  });

  it("refuses a publish real SNS would refuse for a FIFO topic", async () => {
    // Given a FIFO topic with no content-based deduplication.
    const { simAws, topicArn } = await simAwsWithFifoTopic();

    // When a publish leaves out the group, leaves out the deduplication id, or
    // gives a token with a space in it.
    const refusals = await Promise.all([
      publishRefusal(simAws, {
        TopicArn: topicArn,
        MessageGroupId: undefined,
        MessageDeduplicationId: "order-1",
      }),
      publishRefusal(simAws, { TopicArn: topicArn }),
      publishRefusal(simAws, {
        TopicArn: topicArn,
        MessageDeduplicationId: "order 1",
      }),
    ]);

    // Then each is refused.
    for (const error of refusals) {
      assertInstanceOf(error, SimSnsInvalidParameterException);
    }

    assertStringIncludes(refusals[0].message, "MessageGroupId");
    assertStringIncludes(refusals[1].message, "ContentBasedDeduplication");
  });

  it("refuses a deduplication id on a standard topic", async () => {
    // Given a standard topic.
    const { simAws, topicArn } = await simAwsWithTopic();

    // When a publish carries a deduplication id.
    const error = await publishRefusal(simAws, {
      TopicArn: topicArn,
      MessageDeduplicationId: "order-1",
    });

    // Then it is refused.
    assertInstanceOf(error, SimSnsInvalidParameterException);
    assertStringIncludes(error.message, "MessageDeduplicationId");
  });
});
