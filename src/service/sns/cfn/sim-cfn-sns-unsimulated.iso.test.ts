import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertNonNullable,
  assertIdentical,
  assertStringIncludes,
} from "@kensio/smartass";
import { PublishCommand } from "@aws-sdk/client-sns";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

describe("AWS::SNS Resources asking for something simulated SNS does not model", () => {
  /** Deploy a topic with extra properties, and a subscription to it. */
  async function deployed(
    topic: SimCfnTemplateValueRecord,
    subscription: SimCfnTemplateValueRecord,
  ) {
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: {
            Type: "AWS::SNS::Topic",
            Properties: { TopicName: "orders", ...topic },
          },
          Subscribed: {
            Type: "AWS::SNS::Subscription",
            Properties: { TopicArn: { Ref: "OrdersTopic" }, ...subscription },
          },
        },
      },
    });

    await stack.waitForDeployComplete();

    return { simAws, stack };
  }

  const texted = { Protocol: "sms", Endpoint: "+447700900123" };

  it("creates a topic without the properties it does not model", async () => {
    // Given a topic encrypted, traced and logged, as a production template
    // configures one.
    const { simAws, stack } = await deployed(
      {
        KmsMasterKeyId: "alias/aws/sns",
        TracingConfig: "Active",
        DeliveryStatusLogging: [
          { Protocol: "sqs", SuccessFeedbackSampleRate: "100" },
        ],
      },
      texted,
    );

    // Then the topic exists, and each property is recorded with its reason.
    assertNonNullable(simAws.sns().findTopic("orders"));

    const ignored = stack.getResource("OrdersTopic")?.ignoredProperties ?? [];

    assertArrayEquals(
      ignored.map(({ path }) => path),
      ["KmsMasterKeyId", "TracingConfig", "DeliveryStatusLogging"],
    );
    assertStringIncludes(
      ignored[0]?.reason ?? "",
      "simulated SNS does not encrypt messages",
    );
  });

  it("creates a subscription without the properties it does not model", async () => {
    // Given a subscription with a delivery retry policy and a Region.
    const { simAws, stack } = await deployed(
      {},
      {
        ...texted,
        DeliveryPolicy: { healthyRetryPolicy: { numRetries: 5 } },
        Region: "us-east-1",
      },
    );

    // Then a message still reaches the subscribed number.
    assertArrayEquals(
      stack
        .getResource("Subscribed")
        ?.ignoredProperties.map(({ path }) => path) ?? [],
      ["DeliveryPolicy", "Region"],
    );

    await simAws.sns().publish(
      new PublishCommand({
        TopicArn: simAws.sns().findTopic("orders")?.arn.value,
        Message: "order-1",
      }),
    );
    await simAws.backgroundTasksComplete();

    assertArrayLength(simAws.sns().sentSmsMessages(), 1);
  });

  it("skips a subscription over a protocol it does not deliver over", async () => {
    // Given an email subscription, as CDK's EmailSubscription declares one.
    const { simAws, stack } = await deployed(
      {},
      { Protocol: "email", Endpoint: "orders@example.com" },
    );

    // Then the topic is deployed with nothing subscribed to it, and the
    // subscription is recorded as skipped.
    assertNonNullable(simAws.sns().findTopic("orders"));
    assertArrayEmpty(simAws.sns().topicSubscriptions("orders"));
    assertArrayLength(stack.skippedResources, 1);
    assertIdentical(stack.skippedResources[0].logicalId, "Subscribed");
  });

  it("leaves out an inline subscription over such a protocol", async () => {
    // Given a topic declaring an email and an SMS subscription inside itself.
    const { simAws, stack } = await deployed(
      {
        Subscription: [
          { Protocol: "email", Endpoint: "orders@example.com" },
          { Protocol: "sms", Endpoint: "+447700900456" },
        ],
      },
      texted,
    );

    // Then the SMS one is made and the email one is recorded.
    assertArrayLength(simAws.sns().topicSubscriptions("orders"), 2);

    const [ignored] = stack.getResource("OrdersTopic")?.ignoredProperties ?? [];

    assertNonNullable(ignored);
    assertIdentical(ignored.path, "Subscription.0");
    assertStringIncludes(ignored.reason, "email");
  });
});
