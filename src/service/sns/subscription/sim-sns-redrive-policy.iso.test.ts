import { GetSubscriptionAttributesCommand } from "@aws-sdk/client-sns";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simAwsWithSubscription,
  subscribeRefusal,
} from "../../../../test/sns/subscription-fixture.js";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";

describe("SNS subscription redrive policy", () => {
  const queueArnPrefix = "arn:aws:sqs:us-east-1:888888888888";

  async function refusalFor(redrivePolicy: string): Promise<Error> {
    return subscribeRefusal({
      Protocol: "sqs",
      Endpoint: `${queueArnPrefix}:orders-queue`,
      Attributes: { RedrivePolicy: redrivePolicy },
    });
  }

  it("is reported once it is set", async () => {
    // Given a subscription with a redrive policy.
    const { simAws, subscriptionArn } = await simAwsWithSubscription();
    const policy = JSON.stringify({
      deadLetterTargetArn: `${queueArnPrefix}:dead`,
    });
    await simAws.sns().setSubscriptionAttributes({
      input: {
        SubscriptionArn: subscriptionArn,
        AttributeName: "RedrivePolicy",
        AttributeValue: policy,
      },
    });

    // When its attributes are read.
    const { Attributes: attributes } = await simAws
      .sns()
      .getSubscriptionAttributes(
        new GetSubscriptionAttributesCommand({
          SubscriptionArn: subscriptionArn,
        }),
      );

    // Then the policy is among them as it was written.
    assertIdentical(attributes?.["RedrivePolicy"], policy);
  });

  it("refuses a policy naming no queue", async () => {
    // Given values that name no dead-letter queue.
    // When each is set on a subscription.
    const refusals = await Promise.all(
      [
        "not json",
        "[]",
        "{}",
        '{"deadLetterTargetArn":7}',
        '{"deadLetterTargetArn":"arn:aws:sns:us-east-1:888888888888:orders"}',
      ].map(refusalFor),
    );

    // Then each is refused, naming the policy.
    for (const error of refusals) {
      assertInstanceOf(error, SimSnsInvalidParameterException);
      assertStringIncludes(error.message, "RedrivePolicy");
    }
  });

  it("refuses a queue the subscription cannot use", async () => {
    // Given a queue in another Region, one in another Account, and a FIFO queue
    // for a standard topic.
    // When each is made the dead-letter queue.
    const refusals = await Promise.all(
      [
        "arn:aws:sqs:eu-west-2:888888888888:dead",
        "arn:aws:sqs:us-east-1:222222222222:dead",
        `${queueArnPrefix}:dead.fifo`,
      ].map(async (deadLetterTargetArn) =>
        refusalFor(JSON.stringify({ deadLetterTargetArn })),
      ),
    );

    // Then each is refused.
    assertStringIncludes(refusals[0]?.message ?? "", "same Account and Region");
    assertStringIncludes(refusals[1]?.message ?? "", "same Account and Region");
    assertStringIncludes(refusals[2]?.message ?? "", "standard queue");
  });
});
