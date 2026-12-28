import { DeleteStackCommand } from "@aws-sdk/client-cloudformation";
import { DescribeSubscriptionFiltersCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simLogsStreamedRecords } from "../../../../test/logs/subscription-stream-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

const logGroupName = "/aws/lambda/orders";
const logStreamName = "web-1";

/** A stream and the role CloudWatch Logs writes to it as. */
const streamResources: SimCfnTemplateValueRecord = {
  OrdersStream: {
    Type: "AWS::Kinesis::Stream",
    Properties: { Name: "orders", ShardCount: 1 },
  },
  ToStreamRole: {
    Type: "AWS::IAM::Role",
    Properties: {
      AssumeRolePolicyDocument: {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "logs.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        ],
      },
      Policies: [
        {
          PolicyName: "WriteToStream",
          PolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Action: "kinesis:PutRecord",
                Resource: { "Fn::GetAtt": ["OrdersStream", "Arn"] },
              },
            ],
          },
        },
      ],
    },
  },
};

/** The filter properties every one of these stacks deploys. */
const toStream: SimCfnTemplateValueRecord = {
  FilterPattern: "ERROR",
  DestinationArn: { "Fn::GetAtt": ["OrdersStream", "Arn"] },
  RoleArn: { "Fn::GetAtt": ["ToStreamRole", "Arn"] },
};

/** The output that reads the name the filter was given. */
const refToFilter: SimCfnTemplateValueRecord = { Ref: "OrdersErrors" };

/**
 * Deploy a log group, a stream and a subscription filter between them.
 */
async function deploySubscription(
  properties: SimCfnTemplateValueRecord,
  output: SimCfnTemplateValueRecord = refToFilter,
): Promise<{ readonly simAws: SimAws; readonly stack: SimCfnDeployedStack }> {
  const simAws = new SimAws();
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "orders",
    template: {
      Resources: {
        ...streamResources,
        OrdersLogs: {
          Type: "AWS::Logs::LogGroup",
          Properties: { LogGroupName: logGroupName },
        },
        OrdersErrors: {
          Type: "AWS::Logs::SubscriptionFilter",
          Properties: { LogGroupName: { Ref: "OrdersLogs" }, ...properties },
        },
      },
      Outputs: { FilterName: { Value: output } },
    },
  });

  return { simAws, stack };
}

describe("AWS::Logs::SubscriptionFilter", () => {
  it("deploys a filter that delivers what the log group is written", async () => {
    // Given a deployed stack subscribing a stream to a log group.
    const { simAws, stack } = await deploySubscription({
      ...toStream,
      FilterName: "errors",
      Distribution: "Random",
    });

    // When a matching line and another are written.
    await simAws
      .logs()
      .createLogStream({ input: { logGroupName, logStreamName } });
    await simAws.logs().putLogEvents({
      input: {
        logGroupName,
        logStreamName,
        logEvents: [
          { timestamp: simAws.now().getTime(), message: "INFO order placed" },
          { timestamp: simAws.now().getTime(), message: "ERROR order failed" },
        ],
      },
    });
    await simAws.backgroundTasksComplete();

    // Then the matching one reached the stream, and Ref is the filter name.
    const [record] = await simLogsStreamedRecords(simAws, "orders");

    assertArrayEquals(
      record?.document.logEvents.map((event) => event.message),
      ["ERROR order failed"],
    );
    assertIdentical(stack.output("FilterName"), "errors");
    assertArrayEmpty(stack.skippedResources);
  });

  it("names an unnamed filter after the stack and the logical ID", async () => {
    // Given a filter with no FilterName, which is what CDK's
    // SubscriptionFilter construct emits unless one is given.
    const { simAws, stack } = await deploySubscription(toStream);

    // Then it is named for the stack and the logical ID.
    const { subscriptionFilters } = await simAws
      .logs()
      .describeSubscriptionFilters(
        new DescribeSubscriptionFiltersCommand({ logGroupName }),
      );
    const name = subscriptionFilters?.at(0)?.filterName;

    assertStringIncludes(name, "orders-OrdersErrors");
    assertIdentical(stack.output("FilterName"), name);
    assertIdentical(subscriptionFilters?.at(0)?.distribution, "ByLogStream");
  });

  it("records the properties it does not act on", async () => {
    // Given a filter with a property that needs transformers, and one that is
    // not a property at all.
    const { stack } = await deploySubscription({
      ...toStream,
      ApplyOnTransformedLogs: true,
      Colour: "red",
    });

    // Then the filter deployed, and both are recorded.
    const ignored = stack.ignoredProperties.map((property) => property.path);

    assertArrayEmpty(stack.skippedResources);
    assertArrayEquals(ignored, ["ApplyOnTransformedLogs", "Colour"]);
  });

  it("skips a filter whose destination is not simulated", async () => {
    // Given a filter delivering to a logical destination.
    const { simAws, stack } = await deploySubscription({
      FilterPattern: "",
      DestinationArn: "arn:aws:logs:us-east-1:111111111111:destination:central",
    });

    // Then the rest of the stack is there, and the filter is a skip that says
    // which destination it was.
    const [skipped] = stack.skippedResources;

    assertArrayLength(stack.skippedResources, 1);
    assertIdentical(skipped?.logicalId, "OrdersErrors");
    assertStringIncludes(skipped.skippedReason, "destination:central");
    assertIdentical(
      simAws.logs().findLogGroup(logGroupName)?.logGroupName,
      logGroupName,
    );
  });

  it("fails the stack over a role that cannot reach the stream", async () => {
    // When a template leaves the role off, which an account refuses too.
    const error = await assertThrowsErrorAsync(
      async () =>
        await deploySubscription({
          FilterPattern: "",
          DestinationArn: { "Fn::GetAtt": ["OrdersStream", "Arn"] },
        }),
    );

    // Then the deployment fails with the reason.
    assertStringIncludes(error.message, "without roleArn");
  });

  it("refuses an attribute CloudFormation does not return", async () => {
    // Given a template whose output reads an attribute of the filter.
    const error = await assertThrowsErrorAsync(
      async () =>
        await deploySubscription(toStream, {
          "Fn::GetAtt": ["OrdersErrors", "Arn"],
        }),
    );

    // Then it says there is none.
    assertStringIncludes(
      error.message,
      "Unsupported AWS::Logs::SubscriptionFilter attribute Arn",
    );
  });

  it("takes the filter away with the stack", async () => {
    // Given a stack subscribing to a log group it does not own.
    const simAws = new SimAws();

    await simAws.logs().createLogGroup({ input: { logGroupName } });
    await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          ...streamResources,
          OrdersErrors: {
            Type: "AWS::Logs::SubscriptionFilter",
            Properties: { LogGroupName: logGroupName, ...toStream },
          },
        },
      },
    });

    const group = simAws.logs().findLogGroup(logGroupName);

    assertNonNullable(group);
    assertArrayLength(group.subscriptionFilters.all, 1);

    // When it is deleted.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();

    // Then the log group is still there with no filter on it.
    assertIdentical(simAws.logs().findLogGroup(logGroupName), group);
    assertArrayEmpty(group.subscriptionFilters.all);
  });
});
