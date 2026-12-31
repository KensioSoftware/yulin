import { DeleteStackCommand } from "@aws-sdk/client-cloudformation";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertStringStartsWith,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSesEventDestination } from "../configuration-set/event-destination/sim-ses-event-destination.js";

describe("AWS::SES::ConfigurationSetEventDestination", () => {
  /** Deploy a configuration set and one destination on it. */
  async function deploy(
    simAws: SimAws,
    properties: SimCfnTemplateValueRecord,
    attributeName = "Id",
  ): Promise<SimCfnDeployedStack> {
    return await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          Bounces: { Type: "AWS::SNS::Topic", Properties: {} },
          Transactional: {
            Type: "AWS::SES::ConfigurationSet",
            Properties: { Name: "transactional" },
          },
          Events: {
            Type: "AWS::SES::ConfigurationSetEventDestination",
            Properties: {
              ConfigurationSetName: { Ref: "Transactional" },
              ...properties,
            },
          },
        },
        Outputs: {
          Ref: { Value: { Ref: "Events" } },
          Read: { Value: { "Fn::GetAtt": ["Events", attributeName] } },
        },
      },
    });
  }

  function deployed(simAws: SimAws): readonly SimSesEventDestination[] {
    const set = simAws.sesV2().findConfigurationSet("transactional");

    assertNonNullable(set);

    return set.eventDestinations.all;
  }

  it("deploys the destination CDK writes", async () => {
    // Given the event names and casing of the Resource type.
    const simAws = new SimAws();

    // When a destination for a topic in the same stack is deployed.
    const stack = await deploy(simAws, {
      EventDestination: {
        Enabled: true,
        MatchingEventTypes: ["bounce", "renderingFailure", "DELIVERY_DELAY"],
        SnsDestination: { TopicARN: { Ref: "Bounces" } },
      },
    });

    // Then the set has it, named after the stack.
    const [destination, ...others] = deployed(simAws);

    assertArrayEmpty(others);
    assertNonNullable(destination);
    assertTrue(destination.enabled);
    assertStringStartsWith(destination.name, "orders-Events-");
    assertArrayEquals(destination.matchingEventTypes, [
      "BOUNCE",
      "RENDERING_FAILURE",
      "DELIVERY_DELAY",
    ]);
    assertIdentical(destination.target.kind, "sns");
    assertIdentical(
      stack.outputs.get("Ref")?.value,
      `transactional|${destination.name}`,
    );
    assertIdentical(
      stack.outputs.get("Read")?.value,
      stack.outputs.get("Ref")?.value,
    );

    // And deleting the stack takes the set and the destination with it.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();
    assertUndefined(simAws.sesV2().findConfigurationSet("transactional"));
  });

  it("deletes a stack whose destination is already gone", async () => {
    // Given a destination deleted outside the stack that made it.
    const simAws = new SimAws();
    const ses = simAws.sesV2();

    await ses.createConfigurationSet({
      input: { ConfigurationSetName: "shared" },
    });

    const stack = await deploy(simAws, {
      ConfigurationSetName: "shared",
      EventDestination: {
        Name: "sends",
        MatchingEventTypes: ["send"],
        SnsDestination: { TopicARN: { Ref: "Bounces" } },
      },
    });

    await ses.deleteConfigurationSetEventDestination({
      input: { ConfigurationSetName: "shared", EventDestinationName: "sends" },
    });

    // When the stack is deleted.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();

    // Then the deletion completes.
    assertIdentical(stack.status, "DELETE_COMPLETE");
  });

  it("deletes a destination on a set the stack does not own", async () => {
    // Given a set made outside the stack.
    const simAws = new SimAws();
    const ses = simAws.sesV2();

    await ses.createConfigurationSet({
      input: { ConfigurationSetName: "shared" },
    });
    await deploy(simAws, {
      ConfigurationSetName: "shared",
      EventDestination: {
        MatchingEventTypes: ["send"],
        SnsDestination: { TopicARN: { Ref: "Bounces" } },
      },
    });

    const shared = ses.findConfigurationSet("shared");

    assertNonNullable(shared);
    assertArrayLength(shared.eventDestinations.all, 1);

    // When the stack is deleted.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();

    // Then the set is left without it.
    assertArrayEmpty(shared.eventDestinations.all);
  });

  it.each<[string, SimCfnTemplateValueRecord, object]>([
    [
      "an event bus",
      {
        EventBridgeDestination: {
          EventBusArn:
            "arn:aws:events:us-east-1:888888888888:event-bus/default",
        },
      },
      {
        kind: "eventBridge",
        eventBusArn: "arn:aws:events:us-east-1:888888888888:event-bus/default",
      },
    ],
    [
      "a delivery stream",
      {
        KinesisFirehoseDestination: {
          DeliveryStreamARN: "arn:aws:firehose:us-east-1:888888888888:x/events",
          IAMRoleARN: "arn:aws:iam::888888888888:role/Writer",
        },
      },
      {
        kind: "firehose",
        deliveryStreamArn: "arn:aws:firehose:us-east-1:888888888888:x/events",
        iamRoleArn: "arn:aws:iam::888888888888:role/Writer",
      },
    ],
    [
      "metrics",
      {
        CloudWatchDestination: {
          DimensionConfigurations: [
            {
              DimensionName: "campaign",
              DimensionValueSource: "messageTag",
              DefaultDimensionValue: "none",
            },
          ],
        },
      },
      {
        kind: "cloudWatch",
        dimensions: [
          {
            name: "campaign",
            valueSource: "MESSAGE_TAG",
            defaultValue: "none",
          },
        ],
      },
    ],
  ])("deploys a destination for %s", async (_, destination, expected) => {
    // Given a named destination.
    const simAws = new SimAws();

    // When it is deployed.
    await deploy(simAws, {
      EventDestination: {
        Name: "email-events",
        MatchingEventTypes: ["send"],
        ...destination,
      },
    });

    // Then it publishes where the template says.
    const [created] = deployed(simAws);

    assertNonNullable(created);
    assertIdentical(created.name, "email-events");
    assertObjectEquals(created.target, expected);
  });

  it("steps over a destination for Pinpoint", async () => {
    // Given a template that publishes to Pinpoint.
    const simAws = new SimAws();

    // When it is deployed with no output reading the destination.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          Transactional: {
            Type: "AWS::SES::ConfigurationSet",
            Properties: { Name: "transactional" },
          },
          Events: {
            Type: "AWS::SES::ConfigurationSetEventDestination",
            Properties: {
              ConfigurationSetName: { Ref: "Transactional" },
              EventDestination: {
                MatchingEventTypes: ["send"],
                PinpointDestination: { ApplicationArn: "app" },
              },
            },
          },
        },
      },
    });

    // Then the rest of the stack deploys, and the skip is on record.
    assertArrayEmpty(deployed(simAws));
    assertArrayLength(stack.skippedResources, 1);

    const { skippedReason } = stack.skippedResources[0];

    assertNonNullable(skippedReason);
    assertStringIncludes(skippedReason, "Pinpoint");
  });

  const send = { MatchingEventTypes: ["send"] };

  it.each<[string, SimCfnTemplateValueRecord, string]>([
    ["no destination", {}, "EventDestination must be an object"],
    [
      "nowhere to publish",
      { EventDestination: send },
      "exactly one destination",
    ],
    [
      "a dimension list that is not one",
      {
        EventDestination: {
          ...send,
          CloudWatchDestination: { DimensionConfigurations: "campaign" },
        },
      },
      "DimensionConfigurations must be a list",
    ],
    [
      "no dimensions",
      { EventDestination: { ...send, CloudWatchDestination: {} } },
      "at least one dimension",
    ],
    [
      "a dimension with no source",
      {
        EventDestination: {
          ...send,
          CloudWatchDestination: {
            DimensionConfigurations: [{ DimensionName: "campaign" }],
          },
        },
      },
      "Invalid dimension value source",
    ],
    [
      "a set that does not exist",
      {
        ConfigurationSetName: "absent",
        EventDestination: { ...send, SnsDestination: { TopicARN: "topic" } },
      },
      "absent does not exist",
    ],
  ])("fails a deployment with %s", async (_, properties, reason) => {
    // When the template is deployed.
    const error = await assertThrowsErrorAsync(async () => {
      await deploy(new SimAws(), properties);
    });

    // Then the failure names the Resource and what is wrong with it.
    assertStringIncludes(error.message, "Resource Events");
    assertStringIncludes(error.message, reason);
  });

  it("has no attribute but its Id", async () => {
    // When a stack reads another attribute.
    const error = await assertThrowsErrorAsync(async () => {
      await deploy(
        new SimAws(),
        {
          EventDestination: {
            ...send,
            SnsDestination: { TopicARN: { Ref: "Bounces" } },
          },
        },
        "Name",
      );
    });

    assertStringIncludes(error.message, "attribute Name");
  });
});
