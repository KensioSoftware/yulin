/**
 * Driving an alarm on a metric nothing in the simulation publishes.
 */

import {
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.clock().setTo(new Date("2026-08-30T09:00:00Z"));

await simAws.cloudWatch().putMetricAlarm(
  new PutMetricAlarmCommand({
    AlarmName: "OrdersThrottled",
    Namespace: "AWS/DynamoDB",
    MetricName: "ReadThrottleEvents",
    Dimensions: [{ Name: "TableName", Value: "orders" }],
    Statistic: "Sum",
    Period: 300,
    EvaluationPeriods: 3,
    DatapointsToAlarm: 1,
    Threshold: 0,
    ComparisonOperator: "GreaterThanThreshold",
    TreatMissingData: "notBreaching",
  }),
);

// Real DynamoDB publishes this. Simulated DynamoDB publishes no metrics.
simAws
  .cloudWatch()
  .serviceWriter()
  .publish([
    {
      namespace: "AWS/DynamoDB",
      metricName: "ReadThrottleEvents",
      dimensions: [{ Name: "TableName", Value: "orders" }],
      value: 4,
      unit: "Count",
    },
  ]);

await simAws.backgroundTasksComplete();
await simAws.clock().advanceBy({ minutes: 6 });

const { MetricAlarms } = await simAws
  .cloudWatch()
  .describeAlarms(
    new DescribeAlarmsCommand({ AlarmNames: ["OrdersThrottled"] }),
  );

// ALARM.
console.log(MetricAlarms?.[0]?.StateValue);
