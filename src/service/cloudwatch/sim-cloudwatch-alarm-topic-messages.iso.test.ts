import {
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import {
  CreateTopicCommand,
  SetTopicAttributesCommand,
  SubscribeCommand,
} from "@aws-sdk/client-sns";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../lambda/index.js";

interface TopicSetup {
  readonly simAws: SimAws;
  readonly topicArn: string;

  /** Every alarm message a subscriber has been given. */
  readonly messages: object[];
}

/** What SNS invokes a function with. */
interface SnsEvent {
  readonly Records: readonly [{ readonly Sns: { readonly Message: string } }];
}

/**
 * A simulation with a topic that has a function subscribed, and a policy
 * admitting the service named.
 */
async function withTopic(admitted?: string): Promise<TopicSetup> {
  const simAws = new SimAws();
  const messages: object[] = [];
  const functionArn = `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}:function:record`;

  await simAws.lambda().createFunction({
    input: {
      FunctionName: "record",
      Role: `arn:aws:iam::${simAws.defaultAccountId}:role/RecordRole`,
      Code: {
        ZipFile: makeLambdaZipFileInput((event: unknown) => {
          const [record] = (event as SnsEvent).Records;

          messages.push(JSON.parse(record.Sns.Message) as object);
        }),
      },
    },
  });
  await simAws.lambda().addPermission(
    new AddPermissionCommand({
      FunctionName: "record",
      StatementId: "sns",
      Action: "lambda:InvokeFunction",
      Principal: "sns.amazonaws.com",
    }),
  );

  const { TopicArn } = await simAws
    .sns()
    .createTopic(new CreateTopicCommand({ Name: "alerts" }));

  assertNonNullable(TopicArn);
  await simAws.sns().subscribe(
    new SubscribeCommand({
      TopicArn,
      Protocol: "lambda",
      Endpoint: functionArn,
    }),
  );

  if (admitted !== undefined) {
    await simAws.sns().setTopicAttributes(
      new SetTopicAttributesCommand({
        TopicArn,
        AttributeName: "Policy",
        AttributeValue: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: admitted },
              Action: "sns:Publish",
              Resource: TopicArn,
            },
          ],
        }),
      }),
    );
  }

  return { simAws, topicArn: TopicArn, messages };
}

async function fire(
  simAws: SimAws,
  alarm: Partial<PutMetricAlarmCommand["input"]>,
): Promise<void> {
  await simAws.cloudWatch().putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "OrdersFailing",
      EvaluationPeriods: 1,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      ...alarm,
    }),
  );
  await simAws.cloudWatch().setAlarmState(
    new SetAlarmStateCommand({
      AlarmName: "OrdersFailing",
      StateValue: "ALARM",
      StateReason: "Forced",
    }),
  );
  await simAws.backgroundTasksComplete();
}

const failed = { Namespace: "Orders", MetricName: "Failed", Period: 60 };

describe("SimCloudWatch alarm topic messages", () => {
  it("publishes to a topic whose policy admits CloudWatch", async () => {
    // Given a topic with a policy of its own for CloudWatch.
    const { simAws, topicArn, messages } = await withTopic(
      "cloudwatch.amazonaws.com",
    );

    // When an alarm on it fires.
    await fire(simAws, {
      ...failed,
      Statistic: "Sum",
      AlarmActions: [topicArn],
    });

    // Then the message goes out.
    assertArrayLength(messages, 1);
    assertArrayEmpty(simAws.cloudWatch().alarmActionFailures);
  });

  it("records a topic whose policy leaves CloudWatch out", async () => {
    // Given a topic whose policy only admits EventBridge.
    const { simAws, topicArn } = await withTopic("events.amazonaws.com");

    // When an alarm on it fires.
    await fire(simAws, {
      ...failed,
      Statistic: "Sum",
      AlarmActions: [topicArn],
    });

    // Then the failure names the topic.
    const [failure] = simAws.cloudWatch().alarmActionFailures;

    assertStringIncludes(JSON.stringify(failure), topicArn);
  });

  it("describes a percentile alarm in its message", async () => {
    // Given an alarm on a percentile.
    const { simAws, topicArn, messages } = await withTopic();

    // When it fires.
    await fire(simAws, {
      ...failed,
      ExtendedStatistic: "p99",
      EvaluateLowSampleCountPercentile: "ignore",
      AlarmActions: [topicArn],
    });

    // Then the trigger says so.
    assertObjectMatches(messages.at(0) ?? {}, {
      Trigger: {
        MetricName: "Failed",
        StatisticType: "ExtendedStatistic",
        ExtendedStatistic: "p99",
      },
    });
  });

  it("describes the queries of a metric math alarm in its message", async () => {
    // Given an alarm on an expression.
    const { simAws, topicArn, messages } = await withTopic();

    // When it fires.
    await fire(simAws, {
      Metrics: [
        { Id: "rate", Expression: "failed / 60", Label: "Rate" },
        {
          Id: "failed",
          ReturnData: false,
          MetricStat: {
            Metric: { Namespace: "Orders", MetricName: "Failed" },
            Period: 60,
            Stat: "Sum",
          },
        },
      ],
      AlarmActions: [topicArn],
    });

    // Then the trigger lists them.
    assertStringIncludes(
      JSON.stringify(messages.at(0)),
      '"Expression":"failed / 60"',
    );
    assertStringIncludes(
      JSON.stringify(messages.at(0)),
      '"MetricName":"Failed"',
    );
  });

  it("names the child that moved a composite alarm in its message", async () => {
    // Given a composite alarm on a topic.
    const { simAws, topicArn, messages } = await withTopic();

    await fire(simAws, { ...failed, Statistic: "Sum" });

    // When it is created over an alarm that has fired.
    await simAws.cloudWatch().putCompositeAlarm(
      new PutCompositeAlarmCommand({
        AlarmName: "Checkout",
        AlarmRule: "ALARM(OrdersFailing)",
        AlarmActions: [topicArn],
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the message has the rule and the child.
    assertObjectMatches(messages.at(0) ?? {}, {
      AlarmName: "Checkout",
      AlarmRule: "ALARM(OrdersFailing)",
    });
    assertStringIncludes(
      JSON.stringify(messages.at(0)),
      '"TriggeringChildren":["arn:aws:cloudwatch:',
    );
  });

  it.each([
    "null",
    "[]",
    '{"triggeringAlarms":null}',
    '{"triggeringAlarms":[1]}',
  ])(
    "notifies for a composite alarm forced with reason data %s",
    async (StateReasonData) => {
      // Given a composite alarm on a topic.
      const { simAws, topicArn, messages } = await withTopic();

      await simAws.cloudWatch().putCompositeAlarm(
        new PutCompositeAlarmCommand({
          AlarmName: "Checkout",
          AlarmRule: "FALSE",
          AlarmActions: [topicArn],
        }),
      );

      // When it is forced with reason data that names no alarms.
      await simAws.cloudWatch().setAlarmState(
        new SetAlarmStateCommand({
          AlarmName: "Checkout",
          StateValue: "ALARM",
          StateReason: "Forced",
          StateReasonData,
        }),
      );
      await simAws.backgroundTasksComplete();

      // Then the message goes out with no children in it.
      assertStringIncludes(
        JSON.stringify(messages.at(0)),
        '"TriggeringChildren":[]',
      );
    },
  );
});
