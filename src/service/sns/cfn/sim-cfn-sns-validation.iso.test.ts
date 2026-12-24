import {
  assertArrayEmpty,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Deploy one AWS::SNS::Topic and hand back whatever the deployment failed
 * with.
 */
async function deployTopic(
  properties: SimCfnTemplateValueRecord,
): Promise<Error> {
  const simAws = new SimAws();

  return await assertThrowsErrorAsync(async () => {
    await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: { Type: "AWS::SNS::Topic", Properties: properties },
        },
      },
    });
  });
}

/**
 * Deploy one AWS::SNS::Subscription against a deployed topic and hand back
 * whatever the deployment failed with.
 */
async function deploySubscription(
  properties: SimCfnTemplateValueRecord,
): Promise<Error> {
  const simAws = new SimAws();

  return await assertThrowsErrorAsync(async () => {
    await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: {
            Type: "AWS::SNS::Topic",
            Properties: { TopicName: "orders" },
          },
          FulfilmentSubscription: {
            Type: "AWS::SNS::Subscription",
            Properties: { TopicArn: { Ref: "OrdersTopic" }, ...properties },
          },
        },
      },
    });
  });
}

describe("AWS::SNS::Topic validation", () => {
  it("fails a FIFO topic whose name does not end in .fifo", async () => {
    // Given a template asking for a FIFO topic under a standard topic's name.
    const error = await deployTopic({ TopicName: "orders", FifoTopic: true });

    // Then the Resource is invalid, with SNS's own reason inside it, rather
    // than unsupported and stepped over.
    assertStringIncludes(
      error.message,
      "Invalid AWS::SNS::Topic Resource OrdersTopic",
    );
    assertStringIncludes(error.message, "names must end with .fifo");
  });

  it("creates the topic with the tags it declares", async () => {
    // Given a tagged topic, as a CDK app tagging its whole app deploys.
    const simAws = new SimAws();

    // When the stack is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: {
            Type: "AWS::SNS::Topic",
            Properties: {
              TopicName: "orders",
              Tags: [{ Key: "team", Value: "orders" }],
            },
          },
        },
      },
    });

    await stack.waitForDeployComplete();

    // Then the topic holds the tags, and nothing is recorded as skipped.
    const topic = simAws.sns().findTopic("orders");

    assertNonNullable(topic);
    assertObjectEquals(topic.tags.record(), { team: "orders" });
    assertArrayEmpty(stack.getResource("OrdersTopic")?.ignoredProperties ?? []);
  });

  it("fails a topic carrying a property AWS::SNS::Topic does not have", async () => {
    // Given a template with a misspelled property.
    const error = await deployTopic({
      TopicName: "orders",
      DisplayNam: "Orders",
    });

    // Then the topic is not deployed silently missing the setting.
    assertStringIncludes(
      error.message,
      "DisplayNam is not a property of AWS::SNS::Topic",
    );
  });

  it("fails a TopicName that is not a string", async () => {
    const error = await deployTopic({ TopicName: 7 });

    assertStringIncludes(error.message, "TopicName must be a string");
  });

  it("fails a .fifo name on a topic that is not a FIFO topic", async () => {
    // Given a name ending in .fifo and no FifoTopic property.
    const error = await deployTopic({ TopicName: "orders.fifo" });

    assertStringIncludes(
      error.message,
      "Invalid AWS::SNS::Topic Resource OrdersTopic",
    );
    assertStringIncludes(error.message, "needs the FifoTopic attribute");
  });

  it("fails an inline Subscription list that is not a list", async () => {
    const error = await deployTopic({
      TopicName: "orders",
      Subscription: { Protocol: "sqs", Endpoint: "x" },
    });

    assertStringIncludes(
      error.message,
      "Subscription must be a list of subscriptions",
    );
  });

  it("fails an inline Subscription entry that is not an object", async () => {
    const error = await deployTopic({
      TopicName: "orders",
      Subscription: ["sqs"],
    });

    assertStringIncludes(
      error.message,
      "each entry of Subscription must be an object",
    );
  });

  it("fails an inline Subscription entry asking for a filter policy", async () => {
    // Given an inline entry carrying something an inline entry cannot carry.
    // Real CloudFormation gives one a Protocol and an Endpoint and nothing
    // else, so the separate Resource is the only place a filter policy goes.
    const error = await deployTopic({
      TopicName: "orders",
      Subscription: [
        {
          Protocol: "sqs",
          Endpoint: "arn:aws:sqs:us-east-1:888888888888:fulfilment",
          FilterPolicy: { region: ["eu"] },
        },
      ],
    });

    assertStringIncludes(
      error.message,
      "an entry of Subscription carries FilterPolicy",
    );
  });

  it("fails an inline Subscription entry with no Endpoint", async () => {
    const error = await deployTopic({
      TopicName: "orders",
      Subscription: [{ Protocol: "sqs" }],
    });

    assertStringIncludes(
      error.message,
      "each entry of Subscription requires Endpoint to be a string",
    );
  });
});

describe("AWS::SNS::Subscription validation", () => {
  it("fails a subscription with no Protocol", async () => {
    const error = await deploySubscription({ Endpoint: "x" });

    assertStringIncludes(
      error.message,
      "Protocol is required and must be a string",
    );
  });

  it("leaves an absent Endpoint to Subscribe to refuse", async () => {
    // Given a subscription with no Endpoint. Real CloudFormation leaves the
    // property optional, because a protocol such as application carries the
    // destination elsewhere, so the refusal belongs to the protocol.
    const error = await deploySubscription({ Protocol: "sqs" });

    assertStringIncludes(
      error.message,
      "Invalid AWS::SNS::Subscription Resource FulfilmentSubscription",
    );
    assertStringIncludes(error.message, "Endpoint");
  });

  it("fails an sms subscription whose Endpoint is not a phone number", async () => {
    // Given a template texting something that is not an E.164 number.
    const error = await deploySubscription({
      Protocol: "sms",
      Endpoint: "555-0100",
    });

    // Then the Resource is invalid rather than deployed as a subscription that
    // would text nobody.
    assertStringIncludes(
      error.message,
      "Invalid AWS::SNS::Subscription Resource FulfilmentSubscription",
    );
    assertStringIncludes(error.message, "is not an E.164 phone number");
  });

  it("fails a subscription whose Endpoint is not a string", async () => {
    const error = await deploySubscription({ Protocol: "sqs", Endpoint: 7 });

    assertStringIncludes(error.message, "Endpoint must be a string");
  });

  it("fails a subscription whose dead-letter queue is elsewhere", async () => {
    // Given a redrive policy naming a queue in another Region, which real SNS
    // refuses.
    const error = await deploySubscription({
      Protocol: "sqs",
      Endpoint: "arn:aws:sqs:us-east-1:123456789012:fulfilment",
      RedrivePolicy: {
        deadLetterTargetArn: "arn:aws:sqs:ap-south-1:123456789012:dlq",
      },
    });

    assertStringIncludes(
      error.message,
      "must be in the same Account and Region",
    );
  });

  it("fails a subscription carrying a property AWS::SNS::Subscription does not have", async () => {
    const error = await deploySubscription({
      Protocol: "sqs",
      Endpoint: "arn:aws:sqs:us-east-1:123456789012:fulfilment",
      RawMessageDeliver: true,
    });

    assertStringIncludes(
      error.message,
      "RawMessageDeliver is not a property of AWS::SNS::Subscription",
    );
  });

  it("fails a filter policy simulated SNS refuses", async () => {
    // Given a policy using an operator SNS does not have.
    const error = await deploySubscription({
      Protocol: "sqs",
      Endpoint: "arn:aws:sqs:eu-west-2:123456789012:fulfilment",
      FilterPolicy: { source: [{ contains: "10.0" }] },
    });

    assertStringIncludes(
      error.message,
      "Invalid AWS::SNS::Subscription Resource FulfilmentSubscription",
    );
    assertStringIncludes(error.message, "contains");
  });
});
