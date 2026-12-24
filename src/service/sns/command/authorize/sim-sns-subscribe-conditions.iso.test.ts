import { SubscribeCommand } from "@aws-sdk/client-sns";
import {
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simAwsWithPublishingRole,
  simAwsWithTopicPolicy,
  simSnsOrdersTopicArn as topicArn,
} from "../../../../../test/sns/topic-fixture.js";
import { SimSnsAuthorizationErrorException } from "../../error/sim-sns.error.js";

describe("SNS Subscribe condition keys", () => {
  it("lets a topic policy limit what may be subscribed", async () => {
    // Given a topic admitting another Account's queues and nothing else.
    const accountId = "222222222222";
    const simAws = await simAwsWithTopicPolicy(
      JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Principal: { AWS: `arn:aws:iam::${accountId}:root` },
          Action: "SNS:Subscribe",
          Resource: topicArn,
          Condition: {
            StringEquals: { "sns:Protocol": "sqs" },
            StringLike: { "sns:Endpoint": `arn:aws:sqs:*:${accountId}:*` },
          },
        },
      }),
    );
    const arn = await simAwsWithPublishingRole(
      simAws,
      accountId,
      true,
      "sns:Subscribe",
    );
    const subscribe = async (
      protocol: string,
      endpoint: string,
    ): Promise<string | undefined> => {
      const { SubscriptionArn: subscriptionArn } = await simAws.sns().subscribe(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: protocol,
          Endpoint: endpoint,
        }),
        { caller: { kind: "arn", arn } },
      );

      return subscriptionArn;
    };

    // When its Role subscribes one of those queues, a queue of a third Account,
    // and a phone number.
    const allowed = await subscribe(
      "sqs",
      `arn:aws:sqs:us-east-1:${accountId}:orders`,
    );
    const refusals = await Promise.all([
      assertThrowsErrorAsync(async () =>
        subscribe("sqs", "arn:aws:sqs:us-east-1:333333333333:orders"),
      ),
      assertThrowsErrorAsync(async () => subscribe("sms", "+15550100")),
    ]);

    // Then only the first is allowed.
    assertNonNullable(allowed);

    for (const error of refusals) {
      assertInstanceOf(error, SimSnsAuthorizationErrorException);
    }
  });
});
