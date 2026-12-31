# Simulated CloudWatch Metrics

Yulin simulates CloudWatch metrics and alarms in memory. Application code can publish datapoints and
read their statistics through the normal CloudWatch commands. Alarms evaluate on simulated time. They
can notify simulated SNS topics, invoke simulated Lambda functions and send events to simulated
EventBridge.

Simulated Lambda publishes `AWS/Lambda` metrics, simulated SQS publishes `AWS/SQS` metrics, and
simulated Cognito publishes `AWS/Cognito` metrics. Tests can seed other AWS-managed metrics through the service writer described below.

A custom metric's datapoints arrive either from `PutMetricData` or from a CloudWatch Logs metric
filter counting matching log events. See the [CloudWatch Logs docs](../logs/README.md) for the
second route.

CloudWatch specific types are imported from the `@kensio/yulin/cloudwatch` subpath.

## Publishing and reading back a metric

A metric is identified by its namespace, name, and exact set of dimensions. Publish a value and
read it back over a period:

```typescript sim-cloudwatch-publish-and-read
/**
 * Publishing a custom metric and reading it back as statistics.
 */

import {
  GetMetricStatisticsCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();

await metrics.putMetricData(
  new PutMetricDataCommand({
    Namespace: "Orders",
    MetricData: [
      {
        MetricName: "Failed",
        Value: 1,
        Unit: "Count",
        Timestamp: new Date("2026-08-16T09:00:10.000Z"),
        Dimensions: [{ Name: "Channel", Value: "web" }],
      },
    ],
  }),
);

const read = await metrics.getMetricStatistics(
  new GetMetricStatisticsCommand({
    Namespace: "Orders",
    MetricName: "Failed",
    Dimensions: [{ Name: "Channel", Value: "web" }],
    StartTime: new Date("2026-08-16T09:00:00.000Z"),
    EndTime: new Date("2026-08-16T09:05:00.000Z"),
    Period: 60,
    Statistics: ["Sum", "SampleCount"],
  }),
);

// One datapoint, stamped with the start of the minute the value fell in.
console.log(read.Datapoints?.at(0)?.Sum);
```

A datum may state its values as a plain `Value`, as a `StatisticValues` summary, or as `Values` with
matching `Counts`. All three answer the same statistics, and a metric published one way reads back
like a metric published another.

Values are checked the way real CloudWatch checks them. A value sits within -2^360 to 2^360, is
never `NaN` or an infinity, runs to at most 150 unique values in one datum, and carries `Counts`
only alongside the `Values` it counts. `Unit` is the closed `StandardUnit` set on the way in and on
the way out. A query naming a unit CloudWatch lacks fails here as it would in an account.

`ExtendedStatistics` takes percentiles such as `p99`, and the trimmed, winsorized and rank forms
(`tm90`, `tc90`, `ts90`, `wm90`, `IQM` and `PR(100:200)`). They are worked out from the values behind
a period. A period holding a `StatisticValues` summary has no percentile, because a summary leaves
those values out. CloudWatch interpolates percentiles over very large sets, and may differ in the
last digits.

## Metrics are identified by their dimensions

CloudWatch treats each exact set of dimensions as a separate metric. Publishing the same metric name
with two dimension values creates two metrics. A query without dimensions reads only datapoints
published without dimensions.

## Metrics and simulated time

A datum without a `Timestamp` uses the simulation's clock. Set or advance the clock to place
datapoints in exact periods:

```typescript sim-cloudwatch-simulated-time
/**
 * Publishing metrics across simulated minutes, and reading a value per minute.
 */

import {
  GetMetricDataCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();
const startedAt = new Date("2026-08-16T09:00:00.000Z");

await simAws.clock().setTo(startedAt);

// Three failures, one a minute, without waiting three real minutes.
for (let minute = 0; minute < 3; minute++) {
  await metrics.putMetricData(
    new PutMetricDataCommand({
      Namespace: "Orders",
      MetricData: [{ MetricName: "Failed", Value: 1 }],
    }),
  );
  await simAws.clock().advanceBy({ minutes: 1 });
}

const read = await metrics.getMetricData(
  new GetMetricDataCommand({
    MetricDataQueries: [
      {
        Id: "failed",
        MetricStat: {
          Metric: { Namespace: "Orders", MetricName: "Failed" },
          Period: 60,
          Stat: "Sum",
        },
      },
    ],
    StartTime: startedAt,
    EndTime: new Date("2026-08-16T09:03:00.000Z"),
    ScanBy: "TimestampAscending",
  }),
);

// [1, 1, 1]: one failure in each of the three simulated minutes.
console.log(read.MetricDataResults?.at(0)?.Values);
```

`MaxDatapoints` limits how many values one response holds. The rest come back through `NextToken`.

`ListMetrics` reads `RecentlyActive: "PT3H"` against the same clock, so advancing time past the
window drops a metric out of the listing without anything having to expire it.

## Metric math

A `GetMetricData` query may carry an `Expression` over the ids of the other queries. This one turns
two counts into an error rate:

```typescript sim-cloudwatch-metric-math
/**
 * Reading an error rate worked out from two metrics.
 */

import {
  GetMetricDataCommand,
  type MetricDataQuery,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();

await metrics.putMetricData(
  new PutMetricDataCommand({
    Namespace: "Orders",
    MetricData: [
      {
        MetricName: "Failed",
        Value: 2,
        Timestamp: new Date("2026-08-16T09:00:10.000Z"),
      },
      {
        MetricName: "Placed",
        Value: 50,
        Timestamp: new Date("2026-08-16T09:00:20.000Z"),
      },
    ],
  }),
);

const sumOf = (Id: string, MetricName: string): MetricDataQuery => ({
  Id,
  MetricStat: {
    Metric: { Namespace: "Orders", MetricName },
    Period: 60,
    Stat: "Sum",
  },
  ReturnData: false,
});

const read = await metrics.getMetricData(
  new GetMetricDataCommand({
    MetricDataQueries: [
      { Id: "rate", Expression: "100 * failed / placed", Label: "Error rate" },
      sumOf("failed", "Failed"),
      sumOf("placed", "Placed"),
    ],
    StartTime: new Date("2026-08-16T09:00:00.000Z"),
    EndTime: new Date("2026-08-16T09:05:00.000Z"),
  }),
);

// [4]
console.log(read.MetricDataResults?.at(0)?.Values);
```

Expressions take the arithmetic, comparison and logical operators, and these functions: `ABS`, `AVG`,
`CEIL`, `DATAPOINT_COUNT`, `DATE`, `DAY`, `DIFF`, `DIFF_TIME`, `EPOCH`, `FILL`, `FIRST`, `FLOOR`,
`HOUR`, `IF`, `LAST`, `LOG`, `LOG10`, `MAX`, `METRICS`, `METRIC_COUNT`, `MIN`, `MINUTE`, `MONTH`,
`PERIOD`, `RATE`, `RUNNING_SUM`, `STDDEV`, `SUM`, `TIME_SERIES` and `YEAR`. A division by zero leaves
its datapoint out. The metrics of one expression must share a period.

## Metrics a simulated service publishes

Callers publish custom metrics through `PutMetricData`. AWS-managed metrics use namespaces beginning
with `AWS/`, which callers cannot publish into.

Simulated Cognito publishes counts of requests that succeeded and requests it throttled under
`AWS/Cognito`, dimensioned by `UserPool` and `UserPoolClient`. See the [Cognito docs](../cognito/README.md).

Simulated SQS publishes queue depth, message age and message counts under `AWS/SQS`, dimensioned by
`QueueName`. An alarm on a dead-letter queue's `ApproximateNumberOfMessagesVisible` fires when a
message lands there. See the [SQS docs](../sqs/README.md#cloudwatch-metrics).

Simulated Lambda publishes `Invocations`, `Duration`, `Errors` and `Throttles` under `AWS/Lambda`,
dimensioned by `FunctionName`. `Throttles` counts the invocations a reserved concurrency limit turned
away. These metrics require no extra configuration or execution-role permission.

```typescript sim-cloudwatch-lambda-errors
/**
 * An alarm firing on the errors a failing function counted.
 */

import {
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
} from "@aws-sdk/client-cloudwatch";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.clock().setTo(new Date("2026-08-30T09:00:00Z"));
await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/OrdersRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        throw new Error("order has no items");
      }),
    },
  }),
);
await simAws.backgroundTasksComplete();

await simAws.cloudWatch().putMetricAlarm(
  new PutMetricAlarmCommand({
    AlarmName: "OrdersFailing",
    Namespace: "AWS/Lambda",
    MetricName: "Errors",
    Dimensions: [{ Name: "FunctionName", Value: "orders" }],
    Statistic: "Sum",
    Period: 300,
    EvaluationPeriods: 3,
    DatapointsToAlarm: 1,
    Threshold: 0,
    ComparisonOperator: "GreaterThanThreshold",
    TreatMissingData: "notBreaching",
  }),
);

await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "orders" }));
await simAws.backgroundTasksComplete();
await simAws.clock().advanceBy({ minutes: 6 });

const { MetricAlarms } = await simAws
  .cloudWatch()
  .describeAlarms(new DescribeAlarmsCommand({ AlarmNames: ["OrdersFailing"] }));

// ALARM. The invocation counted its own error.
console.log(MetricAlarms?.[0]?.StateValue);
```

`Duration` uses the simulation's clock rather than the host's. A handler that advances the clock
reports that elapsed time, while a handler that leaves it unchanged reports zero duration.
`IteratorAge` uses the same clock. The Lambda documentation describes the value reported by a stream
event source mapping.

## Seeding a metric AWS publishes

`PutMetricData` refuses namespaces beginning with `AWS/`. To test an alarm for another AWS-managed
metric, add the datapoint through `cloudWatch().serviceWriter()`.

```typescript sim-cloudwatch-seed-service-metric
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
```

A datapoint arriving without a `timestamp` is stamped with the simulation's clock. One carrying its own lands where it says, which fills a window without the clock having to be walked through it.

The service writer is a test setup API. `PutMetricData` keeps its reserved-namespace validation.

## Alarms

An alarm changes state on the simulation's clock. It evaluates at the start of every minute, or once an
hour where `EvaluationPeriods` times `Period` is more than a day. Advancing time by twenty minutes
runs twenty evaluations and settles before the next line of the test.

```typescript sim-cloudwatch-alarm
/**
 * An alarm that fires into an SNS topic once two of three minutes breach.
 */

import {
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import { CreateTopicCommand } from "@aws-sdk/client-sns";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();

await simAws.clock().setTo(new Date("2026-08-16T09:00:00.000Z"));

const topic = await simAws
  .sns()
  .createTopic(new CreateTopicCommand({ Name: "orders-alerts" }));

await metrics.putMetricAlarm(
  new PutMetricAlarmCommand({
    AlarmName: "OrdersFailing",
    Namespace: "Orders",
    MetricName: "Failed",
    Statistic: "Sum",
    Period: 60,
    EvaluationPeriods: 3,
    DatapointsToAlarm: 2,
    Threshold: 5,
    ComparisonOperator: "GreaterThanThreshold",
    AlarmActions: [String(topic.TopicArn)],
  }),
);

// Two breaching minutes, without waiting two real minutes.
for (let minute = 0; minute < 2; minute++) {
  await metrics.putMetricData(
    new PutMetricDataCommand({
      Namespace: "Orders",
      MetricData: [{ MetricName: "Failed", Value: 10 }],
    }),
  );
  await simAws.clock().advanceBy({ minutes: 1 });
}

const described = await metrics.describeAlarms(
  new DescribeAlarmsCommand({ AlarmNames: ["OrdersFailing"] }),
);

// "ALARM", and anything subscribed to the topic has the notification.
console.log(described.MetricAlarms?.at(0)?.StateValue);
```

A new alarm is in `INSUFFICIENT_DATA` until its first evaluation. Each evaluation reads back past
`EvaluationPeriods` for datapoints, as real CloudWatch does. `TreatMissingData` applies only where
those periods and the ones before them hold too few datapoints. An alarm over an empty metric with
`TreatMissingData: "breaching"` fires on its first evaluation.

The datapoints that moved an alarm are in its `StateReason` and `StateReasonData`.

### Reaching a subscriber

An alarm notifies through the ordinary `Publish` path. A notification fans out to the topic's
subscriptions exactly as an SDK caller's message would, with the JSON body real CloudWatch sends:
`AlarmName`, `NewStateValue`, `OldStateValue`, `NewStateReason`, `StateChangeTime` and `Trigger`.
Only a change fires anything, and an alarm that stays in `ALARM` across ten periods notifies once.

`SetAlarmState` forces a transition and fires its actions. That is how a test exercises a subscriber
without arranging for a metric to breach at all.

`DisableAlarmActions` turns an alarm's actions off and `EnableAlarmActions` turns them on again. The
alarm goes on evaluating in between.

A topic whose policy leaves out `cloudwatch.amazonaws.com` refuses the notification. The topic a
`CreateTopic` makes admits its own account. The topic has to be in the same region as the alarm. An
action that fails is recorded:

```typescript sim-cloudwatch-alarm-failures
/**
 * Finding out that an alarm action reached nothing.
 */

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

// ...after an alarm with a bad action ARN has fired:
for (const failure of simAws.cloudWatch().alarmActionFailures) {
  console.log(failure.alarmName, failure.actionArn, failure.reason);
}
```

The alarm changes state regardless of the failure, as on real CloudWatch.

### Invoking a Lambda function

A function's ARN is an alarm action too, with or without a version or an alias. The function's
resource policy has to admit `lambda.alarms.cloudwatch.amazonaws.com`:

```typescript sim-cloudwatch-alarm-lambda-action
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
```

### State change events

Every state change puts a `CloudWatch Alarm State Change` event from `aws.cloudwatch` on the default
event bus of the alarm's account and region. An alarm with no actions sends one, and so does an alarm
whose actions are off. This rule pattern matches an alarm firing:

```json
{
  "source": ["aws.cloudwatch"],
  "detail-type": ["CloudWatch Alarm State Change"],
  "detail": { "state": { "value": ["ALARM"] } }
}
```

See the [EventBridge docs](../eventbridge/README.md) for putting a rule and its targets.

### Alarms on metric math and percentiles

`PutMetricAlarm` takes `Metrics` in place of a namespace and metric name. One query returns data, and
the alarm watches that one. The queries are read as `GetMetricData` reads them.

`ExtendedStatistic` takes a percentile in place of a `Statistic`.
`EvaluateLowSampleCountPercentile: "ignore"` keeps an alarm in its state while a period holds too few
values for the percentile to mean much.

## Composite alarms

A composite alarm has a rule over the states of other alarms. It is evaluated when it is created, and
again whenever one of those alarms changes state:

```typescript sim-cloudwatch-composite-alarm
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
```

A rule takes `ALARM`, `OK`, `INSUFFICIENT_DATA`, `AT_LEAST`, `TRUE` and `FALSE`, joined by `AND`, `OR`
and `NOT`. It names an alarm by name or ARN. The alarms it names have to exist, and cannot be deleted
while it names them. Composite alarms that name each other stop being evaluated until one of their
rules changes.

`DescribeAlarms` returns metric alarms unless `AlarmTypes` asks for `CompositeAlarm`. It also answers
`ChildrenOfAlarmName` and `ParentsOfAlarmName`.

A composite alarm's actions are SNS topics and Lambda functions.

## Declaring an alarm in a template

Alarms are nearly always declared in infrastructure rather than created through the SDK, so
`AWS::CloudWatch::Alarm` and `AWS::CloudWatch::CompositeAlarm` are deployed by simulated
CloudFormation. A CDK `MathExpression` alarm deploys too. The alarm a stack creates is the
same thing `PutMetricAlarm` creates. It evaluates on the clock, fires on a transition, and refuses
what the command refuses.

```yaml
OrdersFailing:
  Type: AWS::CloudWatch::Alarm
  Properties:
    AlarmName: OrdersFailing
    Namespace: Orders
    MetricName: Failed
    Statistic: Sum
    Period: 60
    EvaluationPeriods: 3
    DatapointsToAlarm: 2
    Threshold: 5
    ComparisonOperator: GreaterThanThreshold
    AlarmActions:
      - !Ref Alerts
```

`Ref` resolves to the alarm name and `Fn::GetAtt Arn` to the alarm ARN. An `AlarmActions` entry
holding a `Ref` to an `AWS::SNS::Topic` in the same stack resolves to that topic's ARN. A test can
deploy the stack, publish a breaching datapoint, advance the clock and read the notification off
whatever is subscribed. Deleting the stack deletes the alarm and takes its scheduled evaluation back
off the clock with it.

`AlarmName` may be left out, and the alarm is then named after the stack, the logical ID and a tail
derived from both. Real CloudFormation ends a physical ID of the same shape in twelve random
characters, and the tail here comes from the name it follows, giving one alarm the same name at
every deployment. `simAws.cloudWatch().allAlarms()` hands a test the name to pass to
`DescribeAlarms`, and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how a long name is trimmed.

`Tags` are put on the alarm, along with the `aws:cloudformation:` tags of its stack.

An alarm on anomaly detection (`ThresholdMetricId`), on a `Period` under a minute or on an expression
Yulin has no way to evaluate is skipped, and the rest of the stack deploys. `stack.skippedResources`
says which alarms went and why. `PutMetricAlarm` refuses the same alarms by name.

An action other than an SNS topic or a Lambda function is left off the alarm and recorded as an
ignored property. The alarm still evaluates, and still carries out the actions it keeps. A composite
alarm's `ActionsSuppressor` properties are recorded as ignored too, and its actions always run.

`AWS::CloudWatch::Dashboard` and `AWS::CloudWatch::AnomalyDetector` are left undeployed, and recorded
as gaps in the stack.

## Permissions

CloudWatch metrics have no ARN, so every metric action uses a resource of `*`. A policy written
against a fabricated metric ARN such as
`arn:aws:cloudwatch:eu-west-2:111111111111:metric/Orders/Failed` is invalid in Yulin and AWS.

Alarms are the exception, and do have an ARN. `PutMetricAlarm`, `DeleteAlarms`, `SetAlarmState`,
`EnableAlarmActions`, `DisableAlarmActions` and the three tag commands authorize against
`arn:aws:cloudwatch:<region>:<account>:alarm:<name>`. `DescribeAlarms`, `DescribeAlarmHistory` and
`PutCompositeAlarm` authorize against `*`, as on real CloudWatch.

An alarm can be given `Tags` when it is created, and `TagResource`, `UntagResource` and
`ListTagsForResource` work on it afterwards. Tags on an update are ignored. Creating a tagged alarm
needs `cloudwatch:TagResource` as well. A policy can read an alarm's tags as `aws:ResourceTag/<key>`,
the tags of a request as `aws:RequestTag/<key>`, and the actions a request sets as
`cloudwatch:AlarmActions`.

The one way to narrow publishing is the `cloudwatch:namespace` condition key:

```typescript sim-cloudwatch-permissions
/**
 * A simulated IAM policy allowing a Role to publish into one namespace only.
 */

import { PutMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrdersFunctionRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrdersFunctionRole",
    PolicyName: "PublishOrdersMetrics",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "cloudwatch:PutMetricData",
        // Metrics have no ARN, so the namespace condition is what scopes this.
        Resource: "*",
        Condition: { StringEquals: { "cloudwatch:namespace": "Orders" } },
      },
    }),
  }),
);

const asRole = { caller: { kind: "arn", arn: role.Role.Arn } } as const;

await simAws.cloudWatch().putMetricData(
  new PutMetricDataCommand({
    Namespace: "Orders",
    MetricData: [{ MetricName: "Failed", Value: 1 }],
  }),
  asRole,
);

// Publishing into any other namespace as this Role is denied.
```

## Supported operations

- `PutMetricData`, with `Value`, `StatisticValues` and `Values`/`Counts`.
- `ListMetrics`, filtered by namespace, metric name and dimensions, with `RecentlyActive` and
  `NextToken` paging.
- `GetMetricStatistics`, with `SampleCount`, `Average`, `Sum`, `Minimum`, `Maximum` and extended
  statistics over periods of a whole number of minutes, filtered by `Unit`.
- `GetMetricData`, with `MetricStat` queries, metric math, `ScanBy`, `ReturnData`, and paging by
  `MaxDatapoints` and `NextToken`.
- `PutMetricAlarm`, on a metric, a percentile or metric math, and `PutCompositeAlarm`.
- `DescribeAlarms`, `DeleteAlarms`, `SetAlarmState`, `EnableAlarmActions`, `DisableAlarmActions` and
  `DescribeAlarmHistory`.
- SNS and Lambda alarm actions, and a `CloudWatch Alarm State Change` event to EventBridge.
- `TagResource`, `UntagResource` and `ListTagsForResource` on alarms.
- IAM authorization on each action, including alarm-ARN resources, tag conditions,
  `cloudwatch:namespace` and `cloudwatch:AlarmActions`.
- `AWS/Lambda` `Invocations`, `Errors`, `Duration`, `Throttles` and `IteratorAge`, published by
  simulated Lambda itself and read back the way a custom metric is.
- `AWS/SQS` `ApproximateNumberOfMessagesVisible`, `ApproximateNumberOfMessagesNotVisible`,
  `ApproximateAgeOfOldestMessage`, `NumberOfMessagesSent`, `NumberOfMessagesReceived` and
  `NumberOfMessagesDeleted`, published by a simulated queue.
- `AWS/Cognito` `SignIn`, `SignUp`, `TokenRefresh` and `Federation` metrics, each as `Successes` and
  `Throttles`, published by a simulated user pool.
- Seeding a metric AWS publishes, through `cloudWatch().serviceWriter()`, so an alarm on one can be
  driven to a state change from a test.
- `AWS::CloudWatch::Alarm` and `AWS::CloudWatch::CompositeAlarm` in simulated CloudFormation, taken
  down with the stack.

## Limitations

`PutMetricAlarm` and the metric operations refuse an input Yulin cannot act on. A template using one
deploys without that input or without that alarm.

- **Anomaly detection.** `ThresholdMetricId` and `ANOMALY_DETECTION_BAND` are refused. There is no
  trained model here for a band to come from.
- **Some metric math.** `SEARCH`, `SORT`, `SLICE`, `REMOVE_EMPTY`, `LAMBDA`, `SERVICE_QUOTA`,
  `INSIGHT_RULE_METRIC` and `DB_PERF_INSIGHTS` are refused by name, and so are Metrics Insights
  queries (`SELECT`). An expression over metrics with different periods is refused.
- **High-resolution metrics.** `StorageResolution: 1` and periods under a minute are refused. Every
  period here is a whole number of minutes.
- **Cross-account metrics and alarms.** `IncludeLinkedAccounts`, `OwningAccount` and a query's
  `AccountId` for another account are refused. There is no monitoring account.
- **Most metrics AWS publishes.** The `AWS/Lambda`, `AWS/SQS` and `AWS/Cognito` metrics above are
  the only ones a simulated service writes. Lambda's `ConcurrentExecutions` is absent. A test seeds what it needs through the service writer. A CloudWatch Logs metric filter naming
  a reserved namespace is refused when it publishes, as `PutMetricData` refuses a caller naming one.
- **Auto Scaling, EC2, Systems Manager and other alarm actions.** SNS topics and Lambda functions are
  the only targets.
- **Action suppression and mute rules.** `ActionsSuppressor` on `PutCompositeAlarm` is refused, and
  the alarm mute rule commands are absent.
- **Newer alarm settings.** `PutMetricAlarm` refuses warm-up periods, wall clock evaluation windows,
  PromQL alarms and tags in notifications.
- **Log alarms.** `PutLogAlarm` is absent.
- **`Entity` and `EntityMetricData` on `PutMetricData`.** Ignored. An entity links a metric to a
  service in Application Signals.
- **Dashboards, metric streams, Contributor Insights rules and `GetMetricWidgetImage`.** Absent.
- **How old a datapoint may be.** Yulin takes a datapoint more than two weeks old or more than two
  hours in the future. That makes it easier to seed a test window.
- **How long a datapoint is kept.** Yulin keeps every datapoint at the period it was published with.
  CloudWatch rolls datapoints up into longer periods after 15 days and drops them after 15 months.
- **The order of `GetMetricStatistics` datapoints.** Ascending by timestamp. CloudWatch promises no
  order.
