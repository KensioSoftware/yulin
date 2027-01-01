import { CreateTopicCommand } from "@aws-sdk/client-sns";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

const logicalId = "OrdersAlarm";

/** Deploy an alarm with the properties given, beside a topic. */
async function deployAlarm(
  simAws: SimAws,
  properties: SimCfnTemplateValueRecord,
): Promise<SimCfnDeployedStack> {
  return await simAws.cloudFormation().deployTemplate({
    stackName: `orders-${faker.string.alphanumeric(8)}`,
    template: {
      Resources: {
        [logicalId]: {
          Type: "AWS::CloudWatch::Alarm",
          Properties: {
            AlarmName: "OrdersFailing",
            EvaluationPeriods: 1,
            Threshold: faker.number.int({ min: 1, max: 100 }),
            ComparisonOperator: "GreaterThanThreshold",
            ...properties,
          },
        },
        Notifications: { Type: "AWS::SNS::Topic" },
      },
    },
  });
}

const failedOrders = {
  Namespace: "Orders",
  MetricName: "Failed",
  Period: 60,
} as const;

describe("AWS::CloudWatch::Alarm support", () => {
  it.each([
    [
      "a metric math function absent here",
      {
        Metrics: [
          { Id: "all", Expression: "SEARCH('Orders', 'Sum')", Period: 60 },
        ],
      },
      "SEARCH",
    ],
    ["PromQL", { EvaluationCriteria: {} }, "PromQL"],
    [
      "an anomaly band",
      { Metrics: [{ Id: "m1" }], ThresholdMetricId: "band" },
      "anomaly detection",
    ],
    [
      "a high-resolution period",
      { ...failedOrders, Statistic: "Sum", Period: 30 },
      "high-resolution",
    ],
  ])(
    "skips an alarm on %s and deploys the rest",
    async (_form, properties, reason) => {
      // Given a stack with a topic and an alarm a real deploy would take.
      const simAws = new SimAws();

      // When it is deployed.
      const stack = await deployAlarm(simAws, properties);

      // Then the alarm is recorded as skipped, and the topic is there.
      const [skipped] = stack.skippedResources;

      assertArrayLength(stack.skippedResources, 1);
      assertStringIncludes(skipped?.logicalId ?? "", logicalId);
      assertStringIncludes(skipped?.skippedReason ?? "", reason);
      assertUndefined(simAws.cloudWatch().findAlarm("OrdersFailing"));
      assertNonNullable(stack.getResource("Notifications")?.simResource);
    },
  );

  it("leaves off an action it cannot carry out and keeps the topic", async () => {
    // Given an alarm that notifies a topic and stops an instance.
    const simAws = new SimAws();
    const { TopicArn } = await simAws
      .sns()
      .createTopic(new CreateTopicCommand({ Name: faker.string.uuid() }));

    assertNonNullable(TopicArn);

    // When it is deployed.
    const stack = await deployAlarm(simAws, {
      ...failedOrders,
      Statistic: "Sum",
      AlarmActions: [
        `arn:aws:automate:${simAws.defaultRegionName}:ec2:stop`,
        TopicArn,
      ],
    });

    // Then the alarm keeps the topic, and the EC2 action is recorded as ignored.
    const alarm = simAws.cloudWatch().findAlarm("OrdersFailing");
    const ignored = stack.getResource(logicalId)?.ignoredProperties ?? [];

    assertArrayEmpty(stack.skippedResources);
    assertArrayEquals(alarm?.definition.alarmActions, [TopicArn]);
    assertArrayEquals(
      ignored.map((property) => property.path),
      ["AlarmActions.0"],
    );
    assertStringIncludes(ignored.at(0)?.reason ?? "", "ec2:stop");
  });

  it("keeps the percentile and the sample count rule of an alarm", async () => {
    // Given an alarm on a percentile that sits out thin periods.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await deployAlarm(simAws, {
      ...failedOrders,
      ExtendedStatistic: "p99",
      EvaluateLowSampleCountPercentile: "ignore",
    });

    // Then the alarm has both.
    const alarm = await simAws.cloudWatch().describeAlarms({ input: {} });

    assertArrayEmpty(stack.getResource(logicalId)?.ignoredProperties ?? []);
    assertIdentical(alarm.MetricAlarms?.at(0)?.ExtendedStatistic, "p99");
    assertIdentical(
      alarm.MetricAlarms.at(0)?.EvaluateLowSampleCountPercentile,
      "ignore",
    );
  });
});
