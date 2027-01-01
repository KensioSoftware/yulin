import { DeleteStackCommand } from "@aws-sdk/client-cloudformation";
import {
  ListTagsForResourceCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertObjectMatches,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { App, Duration, Stack } from "aws-cdk-lib";
import {
  Alarm,
  AlarmRule,
  AlarmState,
  CompositeAlarm,
  MathExpression,
  Metric,
} from "aws-cdk-lib/aws-cloudwatch";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { CfnTemplateBodyRecord } from "../../cloudformation/template/sim-cfn-template.js";

const metricAlarm = {
  Type: "AWS::CloudWatch::Alarm",
  Properties: {
    AlarmName: "OrdersFailing",
    Namespace: "Orders",
    MetricName: "Failed",
    Statistic: "Sum",
    Period: 60,
    EvaluationPeriods: 1,
    Threshold: 5,
    ComparisonOperator: "GreaterThanThreshold",
  },
};

/** A template with a metric alarm and a composite alarm over it. */
function compositeTemplate(
  properties: SimCfnTemplateValueRecord = {},
): CfnTemplateBodyRecord {
  return {
    Resources: {
      Failing: metricAlarm,
      Checkout: {
        Type: "AWS::CloudWatch::CompositeAlarm",
        Properties: {
          AlarmRule: {
            "Fn::Join": ["", ['ALARM("', { Ref: "Failing" }, '")']],
          },
          ...properties,
        },
      },
    },
    Outputs: {
      Name: { Value: { Ref: "Checkout" } },
      Arn: { Value: { "Fn::GetAtt": ["Checkout", "Arn"] } },
    },
  };
}

describe("AWS::CloudWatch::CompositeAlarm", () => {
  it("deploys over the alarms of its stack and goes with it", async () => {
    // Given a stack with a composite alarm over its metric alarm.
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: compositeTemplate({ AlarmName: "Checkout" }),
    });

    // When the metric alarm fires.
    await simAws.cloudWatch().setAlarmState(
      new SetAlarmStateCommand({
        AlarmName: "OrdersFailing",
        StateValue: "ALARM",
        StateReason: "Forced",
      }),
    );

    const fired = simAws.cloudWatch().findCompositeAlarm("Checkout");

    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();

    // Then the composite alarm fired with it, and both went with the stack.
    assertIdentical(fired?.state, "ALARM");
    assertIdentical(stack.output("Name"), "Checkout");
    assertIdentical(stack.output("Arn"), fired.arn);
    assertArrayEmpty(simAws.cloudWatch().allAlarms());
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Checkout"));
  });

  it("goes with its stack when its rule names an alarm as text", async () => {
    // Given a stack whose rules give CloudFormation no Ref to order by.
    const simAws = new SimAws();
    const composite = (
      AlarmName: string,
      AlarmRule: string,
    ): SimCfnTemplateValueRecord => ({
      Type: "AWS::CloudWatch::CompositeAlarm",
      Properties: { AlarmName, AlarmRule },
    });

    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          Failing: metricAlarm,
          Checkout: composite("Checkout", 'ALARM("OrdersFailing")'),
          Shop: composite("Shop", 'ALARM("Checkout")'),
        },
      },
    });

    // When the stack is deleted.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
    await simAws.backgroundTasksComplete();

    // Then every alarm has gone.
    assertIdentical(stack.status, "DELETE_COMPLETE");
    assertArrayEmpty(simAws.cloudWatch().allAlarms());
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Checkout"));
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Shop"));
  });

  it("names an alarm, and records the suppressor it leaves out", async () => {
    // Given a composite alarm with no name, a suppressor, tags and an action
    // nothing here carries out.
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: compositeTemplate({
        ActionsSuppressor: "Maintenance",
        AlarmActions: ["arn:aws:ssm:us-east-1:888888888888:opsitem:1"],
        Tags: [{ Key: "team", Value: "orders" }],
      }),
    });

    // When the alarm and its tags are read.
    const alarmName = stack.output("Name");
    const alarm = simAws.cloudWatch().findCompositeAlarm(alarmName);
    const { Tags } = await simAws
      .cloudWatch()
      .listTagsForResource(
        new ListTagsForResourceCommand({ ResourceARN: alarm?.arn }),
      );

    // Then it has a generated name and its tags, and the stack says what was
    // left out.
    assertStringIncludes(alarmName, "orders-Checkout-");
    assertObjectMatches(Tags?.find(({ Key }) => Key === "team") ?? {}, {
      Value: "orders",
    });
    assertArrayEmpty(alarm?.definition.alarmActions ?? ["missing"]);
    assertArrayEquals(
      stack.ignoredProperties.map(({ path }) => path),
      ["AlarmActions.0", "ActionsSuppressor"],
    );
  });

  it("deploys the math and composite alarms CDK synthesizes", async () => {
    // Given a CDK stack with an alarm on a MathExpression, and a composite
    // alarm over it.
    const app = new App();
    const stack = new Stack(app, "orders", {
      analyticsReporting: false,
    });
    const metric = (metricName: string): Metric =>
      new Metric({
        namespace: "Orders",
        metricName,
        statistic: "Sum",
        dimensionsMap: { Channel: "web" },
      });
    const rate = new Alarm(stack, "ErrorRate", {
      metric: new MathExpression({
        expression: "100 * failed / placed",
        usingMetrics: { failed: metric("Failed"), placed: metric("Placed") },
        period: Duration.minutes(1),
      }),
      threshold: 5,
      evaluationPeriods: 1,
    });

    new CompositeAlarm(stack, "Checkout", {
      compositeAlarmName: "Checkout",
      alarmRule: AlarmRule.allOf(
        AlarmRule.fromAlarm(rate, AlarmState.ALARM),
        AlarmRule.fromBoolean(true),
      ),
    });

    // When it is deployed.
    const simAws = new SimAws();
    const deployed = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: app.synth().getStackByName("orders")
        .template as CfnTemplateBodyRecord,
    });

    // Then both alarms are there, with nothing skipped or ignored.
    const [alarm] = simAws.cloudWatch().allAlarms();

    assertArrayEmpty(deployed.skippedResources);
    assertArrayEmpty(
      deployed.ignoredProperties.filter(({ resourceType }) =>
        resourceType.startsWith("AWS::CloudWatch"),
      ),
    );
    assertArrayLength(simAws.cloudWatch().allAlarms(), 1);
    assertStringIncludes(
      JSON.stringify(alarm?.definition),
      "100 * failed / placed",
    );
    assertIdentical(
      simAws.cloudWatch().findCompositeAlarm("Checkout")?.state,
      "OK",
    );
  });
});
