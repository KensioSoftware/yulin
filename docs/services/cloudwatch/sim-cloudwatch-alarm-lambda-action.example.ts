/**
 * An alarm that invokes a function when it fires.
 */

import {
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const received: unknown[] = [];

const respond = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "respond",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/RespondRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: unknown) => {
        received.push(event);
      }),
    },
  }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "respond",
    StatementId: "alarms",
    Action: "lambda:InvokeFunction",
    Principal: "lambda.alarms.cloudwatch.amazonaws.com",
    SourceAccount: simAws.defaultAccountId,
  }),
);

await simAws.cloudWatch().putMetricAlarm(
  new PutMetricAlarmCommand({
    AlarmName: "OrdersFailing",
    Namespace: "Orders",
    MetricName: "Failed",
    Statistic: "Sum",
    Period: 60,
    EvaluationPeriods: 1,
    Threshold: 5,
    ComparisonOperator: "GreaterThanThreshold",
    AlarmActions: [respond.FunctionArn],
  }),
);

await simAws.cloudWatch().setAlarmState(
  new SetAlarmStateCommand({
    AlarmName: "OrdersFailing",
    StateValue: "ALARM",
    StateReason: "Exercising the responder",
  }),
);
await simAws.backgroundTasksComplete();

// One event, with the alarm under `alarmData`.
console.log(received.length);
