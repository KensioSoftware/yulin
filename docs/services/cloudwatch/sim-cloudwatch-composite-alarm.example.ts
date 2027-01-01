/**
 * A composite alarm that fires only while two alarms are both in ALARM.
 */

import {
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();

for (const AlarmName of ["OrdersFailing", "OrdersSlow"]) {
  await metrics.putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName,
      Namespace: "Orders",
      MetricName: AlarmName,
      Statistic: "Sum",
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
    }),
  );
}

await metrics.putCompositeAlarm(
  new PutCompositeAlarmCommand({
    AlarmName: "Checkout",
    AlarmRule: "ALARM(OrdersFailing) AND ALARM(OrdersSlow)",
  }),
);

for (const AlarmName of ["OrdersFailing", "OrdersSlow"]) {
  await metrics.setAlarmState(
    new SetAlarmStateCommand({
      AlarmName,
      StateValue: "ALARM",
      StateReason: "Exercising the composite alarm",
    }),
  );
}

// "ALARM"
console.log(metrics.findCompositeAlarm("Checkout")?.state);
