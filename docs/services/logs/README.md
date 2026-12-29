# Simulated CloudWatch Logs

Yulin simulates CloudWatch Logs in memory. It stores log groups, streams, and events. Application
code can write events through the normal SDK commands, and tests can read one stream with
`GetLogEvents` or search a group with `FilterLogEvents`.

CloudWatch Logs specific types are imported from the `@kensio/yulin/logs` subpath.

## Writing and searching log events

`FilterLogEvents` searches every stream in a group. A test can find an event without knowing which
execution environment wrote it.

```typescript sim-logs-write-and-search
/**
 * Writing log events to a simulated log group and searching for one.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  FilterLogEventsCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logs = simAws.logs();

const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/16/[$LATEST]0f7c1a";

await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await logs.createLogStream(
  new CreateLogStreamCommand({ logGroupName, logStreamName }),
);

await logs.putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: simAws.now().getTime(),
        message: "INFO handling order-1",
      },
      {
        timestamp: simAws.now().getTime(),
        message: "ERROR order has no items",
      },
    ],
  }),
);

const found = await logs.filterLogEvents(
  new FilterLogEventsCommand({ logGroupName, filterPattern: "ERROR" }),
);

// One event, from the stream that wrote it.
console.log(found.events?.length, found.events?.[0]?.logStreamName);
```

A write needs both the group and the stream to exist already. Real CloudWatch Logs refuses a write
to either one that is absent. A missing `logs:CreateLogStream` permission therefore shows up as a failure, where
otherwise the logs would quietly never appear.

An event can be turned away while the rest of its batch is written. The limits are measured from
simulated time.

| Event                                     | Reported in `rejectedLogEventsInfo` |
| ----------------------------------------- | ----------------------------------- |
| more than two hours in the future         | `tooNewLogEventStartIndex`          |
| more than 14 days old                     | `tooOldLogEventEndIndex`            |
| older than the retention of the log group | `expiredLogEventEndIndex`           |

`PutLogEvents` succeeds either way, as it does in an account. A test writing fixed timestamps sets
the clock near them first, with `simAws.clock().setTo(...)`. A batch spanning more than 24 hours is
refused whole as `InvalidParameterException`. Events over 14 days old or over two hours ahead are left
out of that span.

`FilterLogEvents` answers oldest first. Setting `startFromHead` to `false` asks for the newest first,
and needs a `startTime` in 2024 or later. A `nextToken` keeps the order of the search that issued it.
`FilterLogEvents`, `GetLogEvents` and `DescribeLogStreams`
take a `logGroupIdentifier` (a name or an ARN) in place of `logGroupName`.

## Filter patterns

`FilterLogEvents`, metric filters and subscription filters read the same three pattern syntaxes. The
first character decides which one a pattern is in.

A plain text pattern matches terms as case sensitive substrings.

| Pattern                | Matches                                          |
| ---------------------- | ------------------------------------------------ |
| `ERROR`                | messages containing `ERROR`                      |
| `ERROR orders`         | messages containing both terms                   |
| `?ERROR ?WARN`         | messages containing either term                  |
| `ERROR -Throttling`    | messages containing `ERROR` but not `Throttling` |
| `"order has no items"` | messages containing that exact phrase            |
| `%time.?out%`          | messages the regular expression matches          |

An omitted or empty pattern matches everything. CloudWatch Logs ignores the `?` terms of a pattern
that has any other kind of term, and Yulin does the same. `?ERROR ?WARN orders` matches every
message containing `orders`.

### JSON patterns

A pattern in curly brackets matches a log event whose whole message is a JSON object. A line with
text before the JSON does not match.

| Pattern                                           | Matches                                               |
| ------------------------------------------------- | ----------------------------------------------------- |
| `{ $.level = "ERROR" }`                           | a string, where `*` matches any run of characters     |
| `{ $.latency > 500 }`                             | a number, with `=`, `!=`, `<`, `<=`, `>` and `>=`     |
| `{ $.route = %^/orders/[0-9]+$% }`                | a regular expression                                  |
| `{ $.items[0].sku = "A1" }`                       | one element of an array                               |
| `{ $.items[*].sku = "A1" }`                       | any element of an array                               |
| `{ $.['cluster.name'] = "orders" }`               | a property with a dot in its name                     |
| `{ $.isRetry IS TRUE }`                           | `IS` takes `TRUE`, `FALSE` and `NULL`                 |
| `{ $.error NOT EXISTS }`                          | an event without the property                         |
| `{ ($.a = 1 \|\| $.b = 2) && $.level = "ERROR" }` | both sides of `&&`, with brackets grouping the `\|\|` |

### Space-delimited patterns

A pattern in square brackets names the fields of a line in order. Text between square brackets or
double quotation marks in the line is one field.

| Pattern                                      | Matches                                            |
| -------------------------------------------- | -------------------------------------------------- |
| `[level = ERROR, message]`                   | a line whose first word is `ERROR`                 |
| `[level = ERROR \|\| level = WARN, message]` | a line whose first word is either                  |
| `[ip, ..., status = 5*, bytes > 1000]`       | a condition on two fields, with `...` for the rest |

The last field takes the rest of a line that has more words than the pattern has fields. A line with
fewer words does not match.

### Trying a pattern

`TestMetricFilter` reports which of up to 50 sample messages a pattern matches, and the values it
read out of each. It needs no log group.

```typescript sim-logs-test-metric-filter
/**
 * Trying a space-delimited filter pattern against two access log lines.
 */

import { TestMetricFilterCommand } from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const { matches } = await simAws.logs().testMetricFilter(
  new TestMetricFilterCommand({
    filterPattern: "[ip, request, status = 5*, bytes]",
    logEventMessages: [
      '127.0.0.1 "GET /orders HTTP/1.1" 200 512',
      '127.0.0.1 "GET /orders HTTP/1.1" 503 48',
    ],
  }),
);

// 1, the position of the second message.
console.log(matches?.[0]?.eventNumber);

// { $ip: "127.0.0.1", $request: "GET /orders HTTP/1.1", $status: "503", $bytes: "48" }
console.log(matches?.[0]?.extractedValues);
```

## Reading one stream

`GetLogEvents` reads a single stream and pages in both directions. With no token it answers with
the newest events, as real CloudWatch Logs does. `startFromHead` starts at the oldest. Following
`nextForwardToken` walks towards newer events, and reaching the end gives the same token back. A
caller polling a stream keeps it and asks again.

Both readers narrow to a half open time window. An event whose timestamp equals `startTime` is
included, and one whose timestamp equals `endTime` is left out.

A token marks a place beside one event. It holds its place when events before it expire part-way
through a walk, and an event already read is not read again.

```typescript sim-logs-read-a-stream
/**
 * Paging through one simulated log stream from the oldest event.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  GetLogEventsCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logs = simAws.logs();

const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/16/[$LATEST]0f7c1a";

await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await logs.createLogStream(
  new CreateLogStreamCommand({ logGroupName, logStreamName }),
);
await logs.putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [1, 2, 3, 4, 5].map((second) => ({
      timestamp: simAws.now().getTime() + second * 1000,
      message: `line ${second}`,
    })),
  }),
);

let nextToken: string | undefined;
const read: string[] = [];

for (;;) {
  const page = await logs.getLogEvents(
    new GetLogEventsCommand({
      logGroupName,
      logStreamName,
      startFromHead: true,
      limit: 2,
      nextToken,
    }),
  );

  if (page.events === undefined || page.events.length === 0) break;

  read.push(...page.events.map((event) => event.message));
  nextToken = page.nextForwardToken;
}

console.log(read);
```

## Retention

A log group drops an event once it is older than the group's retention. A log group without a
retention setting keeps events forever, matching the AWS default. Moving the clock is enough to see
an event go.

The accepted values are a fixed set. A reasonable-looking `retentionInDays: 10` is refused here
exactly as it is by an account.

```typescript sim-logs-retention
/**
 * Seeing a log event expire.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  FilterLogEventsCommand,
  PutLogEventsCommand,
  PutRetentionPolicyCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logs = simAws.logs();

const logGroupName = "/orders/api";
const logStreamName = "web-1";

await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await logs.createLogStream(
  new CreateLogStreamCommand({ logGroupName, logStreamName }),
);
await logs.putRetentionPolicy(
  new PutRetentionPolicyCommand({ logGroupName, retentionInDays: 14 }),
);
await logs.putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [{ timestamp: simAws.now().getTime(), message: "order placed" }],
  }),
);

await simAws.clock().advanceBy({ days: 15 });

const found = await logs.filterLogEvents(
  new FilterLogEventsCommand({ logGroupName }),
);

console.log(found.events?.length); // 0
```

`DescribeLogGroups` reports `retentionInDays` for a test checking the value a stack set. Its
`storedBytes` leaves expired events out. A stream stays in place when its last event has gone, and
`DeleteLogStream` removes one.

## Lambda handler output

A simulated Lambda function writes its output to `/aws/lambda/<function name>`, whether it runs from
a zip archive or an in-process handler. Search that group to assert on handler output.

```typescript sim-logs-lambda-output
/**
 * Asserting on what a simulated Lambda handler logged.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/OrdersRole`,
    Handler: "index.handler",
    Code: {
      ZipFile: makeLambdaCodeZip({
        "index.js":
          "exports.handler = async () => {\n" +
          '  console.error("ERROR order has no items");\n' +
          "};\n",
      }),
    },
  }),
);

await simAws.backgroundTasksComplete();
await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "orders" }));

const found = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/aws/lambda/orders",
    filterPattern: "ERROR",
  }),
);

console.log(found.events?.[0]?.message);
```

Output also remains visible in the terminal to help diagnose failing tests.

An invocation that ends in an uncaught error leaves an `ERROR Invoke Error` line in the group
after whatever it printed, carrying the error's type, its message and its stack. The
[simulated Lambda docs](https://yulinsim.dev/services/lambda/ "Simulated Lambda usage docs") show
one.

Each invocation's `context.logGroupName` and `context.logStreamName` name the group and stream that
were actually written to. Stream names use the real `YYYY/MM/DD/[$LATEST]<hash>` format. The hash
identifies the execution environment, and one environment serves more than one request. Match the
shape in a test, and leave the value alone.

Writing on this path is unconditional. A real function needs `logs:CreateLogGroup` and
`logs:PutLogEvents` on its execution Role, and one without them produces no logs at all, in silence.
Yulin always captures this output so missing log permissions do not hide diagnostic messages in
tests.

## Declaring a log group in a template

`AWS::Logs::LogGroup` is deployed by simulated CloudFormation. A test can then assert on the
retention a stack gave a group.

```yaml
OrdersLogs:
  Type: AWS::Logs::LogGroup
  Properties:
    LogGroupName: /aws/lambda/orders
    RetentionInDays: 14
```

`Ref` resolves to the log group name, and `Fn::GetAtt Arn` to the ARN with its trailing `:*`. That is
the form a policy has to name. A template granting a function permission on its own log group gets a
resource that reaches the streams inside it.

`LogGroupName`, `RetentionInDays` and `Tags` are the properties acted on. A `RetentionInDays`
outside the set AWS accepts fails the deploy, where otherwise it would only be found on a real one.
Everything else is recorded as an ignored property. A reader can see what a deployed group leaves out, and the
stack still deploys.

Two divergences to know about:

- **A group that already exists is taken over.** Real CloudFormation fails a deploy that declares a
  log group already in the account. That is a genuine misconfiguration there and pure noise here,
  where a Lambda function that logged during test setup has already created `/aws/lambda/orders`.
  The template's `Tags` are put on the group it takes over through `TagResource`.
- **An update replaces the group.** Simulated CloudFormation has no in-place update at all. Any
  resource whose template entry changed is deleted and created again. The retention ends up correct,
  but the events the group held are gone, where a real update to `RetentionInDays` keeps them.

## Delivering logs from another service

CloudWatch Logs delivery connects a service's log source to a destination. CloudFront standard
logging v2 uses a delivery source, a delivery destination, and a delivery.

The source identifies the resource and log type. The destination identifies where logs would go and
their output format. The delivery joins them.

```typescript sim-logs-delivery
/**
 * Setting up CloudFront standard logging v2 delivery into a bucket.
 */

import { CreateDistributionCommand } from "@aws-sdk/client-cloudfront";
import {
  CreateDeliveryCommand,
  DescribeDeliveriesCommand,
  PutDeliveryDestinationCommand,
  PutDeliverySourceCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logs = simAws.logs();

const distribution = await simAws.cloudFront().createDistribution(
  new CreateDistributionCommand({
    DistributionConfig: {
      CallerReference: "site",
      Comment: "Static site distribution",
      Enabled: true,
      Origins: {
        Quantity: 1,
        Items: [
          {
            Id: "site-origin",
            DomainName: "origin.example.com",
            CustomOriginConfig: {
              HTTPPort: 80,
              HTTPSPort: 443,
              OriginProtocolPolicy: "https-only",
            },
          },
        ],
      },
      DefaultCacheBehavior: {
        TargetOriginId: "site-origin",
        ViewerProtocolPolicy: "redirect-to-https",
      },
    },
  }),
);

await logs.putDeliverySource(
  new PutDeliverySourceCommand({
    name: "site-access-logs",
    resourceArn: `arn:aws:cloudfront::${simAws.defaultAccountId}:distribution/${distribution.Distribution?.Id}`,
    logType: "ACCESS_LOGS",
  }),
);

const destination = await logs.putDeliveryDestination(
  new PutDeliveryDestinationCommand({
    name: "site-access-logs",
    outputFormat: "json",
    deliveryDestinationConfiguration: {
      destinationResourceArn: "arn:aws:s3:::example-access-logs",
    },
  }),
);

await logs.createDelivery(
  new CreateDeliveryCommand({
    deliverySourceName: "site-access-logs",
    deliveryDestinationArn: destination.deliveryDestination?.arn,
    s3DeliveryConfiguration: {
      suffixPath: "{DistributionId}/{yyyy}/{MM}/{dd}/{HH}",
      enableHiveCompatiblePath: true,
    },
  }),
);

const deliveries = await logs.describeDeliveries(
  new DescribeDeliveriesCommand({}),
);

// S3, and the layout the bucket will be partitioned by.
console.log(
  deliveries.deliveries?.[0]?.deliveryDestinationType,
  deliveries.deliveries?.[0]?.s3DeliveryConfiguration?.suffixPath,
);
```

The delivery destination has an ARN of its own, and `CreateDelivery` names that one. The bucket
behind it keeps its own ARN, and the two are easy to mix up.

The service a delivery source is for is read off the resource ARN. A caller never states it. These
rules from real AWS are modelled here, each of them a deploy that looks fine until it runs:

- **The distribution has to be there.** A CloudFront delivery source over a distribution the
  simulated account never created fails with `ResourceNotFoundException`, and so does one whose ARN
  names another account. Pin a real distribution id in a template and the deploy fails here the way
  it would in an account. A `SimLogs` built on its own has no CloudFront to look in and keeps taking
  any ARN, so a test about delivery alone needs no distribution.
- **One delivery source per resource.** A second source over a distribution that already has one
  fails with `ConflictException`, carrying the message an account gives, "This ResourceId has
  already been used in another Delivery Source in this account".
- **A delivery holds both its ends.** Deleting the source or the destination while a delivery joins
  them fails with `ConflictException`. The delivery goes first, and CloudFormation orders that
  itself when a stack is deleted.
- **CloudFront supports only `ACCESS_LOGS`.** Any other `logType` over a distribution is
  refused.
- **CloudFront delivery is set up from `us-east-1`**, whatever region the destination bucket is in.
  A CloudFront delivery source put from anywhere else is refused.
- **Hive compatible paths write the `key=` half themselves.** A suffix path naming the partition
  keys as well is refused. Delivery turns `{yyyy}` into `year=2026`, and `year={yyyy}` arrives
  doubled, which an account answers with "Provided suffixPath is invalid".
- **Output format is fixed once the destination exists.** A `PutDeliveryDestination` that would
  change it is refused. Changing a format means deleting the destination and making it again.
- **Parquet is written to S3 only.** A log group or Firehose destination asking for it is refused.

The suffix path decides the key each log file lands under. `{DistributionId}`, `{distributionid}`,
`{yyyy}`, `{MM}`, `{dd}`, `{HH}` and `{accountid}` are substituted, and a variable outside that set
is refused. Delivery would write the text out literally, and the bucket would look partitioned when
it was not. A path over the 256 characters CloudWatch Logs takes is refused too.

Under `enableHiveCompatiblePath`, delivery writes each segment as `key=value` and supplies the key
itself. `{yyyy}` lands as `year=2026` and `{distributionid}` as `distributionid=E1EXAMPLE1234`. A
suffix path naming those keys is refused, because the key would arrive twice. Leave the segments as
bare variables and let delivery name them.

### Declaring delivery in a template

A CloudFormation template can declare the same three resources alongside the CloudFront distribution.
The source's `ResourceArn` can use `Ref` to include the generated distribution ID. A hard-coded ID
for a missing distribution fails deployment (see [the rules above](#delivering-logs-from-another-service)).

```yaml
SiteDistribution:
  Type: AWS::CloudFront::Distribution
  Properties:
    DistributionConfig:
      Enabled: true
      Origins:
        Items:
          - Id: site-origin
            DomainName: origin.example.com
            CustomOriginConfig:
              OriginProtocolPolicy: https-only
      DefaultCacheBehavior:
        TargetOriginId: site-origin
        ViewerProtocolPolicy: redirect-to-https

AccessLogsSource:
  Type: AWS::Logs::DeliverySource
  Properties:
    Name: site-access-logs
    ResourceArn:
      !Join [
        "",
        [
          "arn:aws:cloudfront::",
          !Ref "AWS::AccountId",
          ":distribution/",
          !Ref SiteDistribution,
        ],
      ]
    LogType: ACCESS_LOGS

AccessLogsDestination:
  Type: AWS::Logs::DeliveryDestination
  Properties:
    Name: site-access-logs
    DestinationResourceArn: arn:aws:s3:::example-access-logs
    OutputFormat: json

AccessLogsDelivery:
  Type: AWS::Logs::Delivery
  Properties:
    DeliverySourceName: !Ref AccessLogsSource
    DeliveryDestinationArn: !GetAtt AccessLogsDestination.Arn
    S3SuffixPath: "{DistributionId}/{yyyy}/{MM}/{dd}/{HH}"
    S3EnableHiveCompatiblePath: true
```

The template carries the S3 layout as two flat properties, and the API takes them nested under
`s3DeliveryConfiguration`.

`Ref` resolves to the name on the source and the destination, and to the delivery ID on the
delivery. CloudWatch Logs issues that ID. A template cannot predict it.

`Fn::GetAtt` gives `Arn` on all three. The source also publishes `Service` and `ResourceArns`, and
the delivery publishes `DeliveryId` and `DeliveryDestinationType`. The destination publishes only
`Arn`. Read `DeliveryDestinationType` from the delivery rather than the destination. CloudFormation
refuses attributes outside this set.

`Tags` and `DeliveryDestinationPolicy` are recorded as ignored properties, and the stack still
deploys.

## Subscription filters

A subscription filter delivers the events matching its pattern to a Lambda function, a Kinesis stream
or a Firehose stream. This one forwards errors to a function.

```typescript sim-logs-subscription-filter
/**
 * Delivering matched log events to a simulated Lambda function.
 */

import { gunzipSync } from "node:zlib";

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutSubscriptionFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/16/[$LATEST]0f7c1a";
const received: string[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "error-tracker",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/TrackerRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (event: { awslogs: { data: string } }) => {
          const decoded = JSON.parse(
            gunzipSync(Buffer.from(event.awslogs.data, "base64")).toString(),
          ) as { logEvents: { message: string }[] };

          received.push(...decoded.logEvents.map((line) => line.message));

          return "recorded";
        },
      ),
    },
  }),
);

// CloudWatch Logs invokes as a regional service principal, so this is the
// grant a subscription filter needs on the function's side.
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "error-tracker",
    StatementId: "logs",
    Action: "lambda:InvokeFunction",
    Principal: `logs.${simAws.defaultRegionName}.amazonaws.com`,
  }),
);
await simAws.backgroundTasksComplete();

await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

await simAws.logs().putSubscriptionFilter(
  new PutSubscriptionFilterCommand({
    logGroupName,
    filterName: "errors-to-tracker",
    filterPattern: "ERROR",
    destinationArn: `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}:function:error-tracker`,
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: simAws.now().getTime(),
        message: "INFO starting",
      },
      {
        timestamp: simAws.now().getTime(),
        message: "ERROR order has no items",
      },
    ],
  }),
);

// Delivery happens after the write is answered, as it does in an account.
await simAws.backgroundTasksComplete();

console.log(received);
```

The payload is the real one. An `awslogs.data` field holds the base64 of a gzipped JSON document
with `messageType`, `owner`, `logGroup`, `logStream`, `subscriptionFilters` and `logEvents`. A
handler written against a real subscription decodes it unchanged.

Each entry of `logEvents` has an `id`, a `timestamp` and a `message`. A space-delimited pattern adds
`extractedFields`, holding the fields it read by name without the `$`.

The behaviour in detail:

- **Delivery is asynchronous.** `PutLogEvents` is answered before anything is delivered. A test
  waits with `await simAws.backgroundTasksComplete()`. A destination that throws leaves the write
  that triggered it alone.
- **A failed delivery is kept.** Real CloudWatch Logs tells nobody when a delivery fails, and it
  becomes a metric nobody is watching. `simAws.logs().subscriptionFailures` holds them. A test can
  find out that the subscription it set up never reached anything.
- **The destination is checked when the filter is put.** A function that has yet to grant
  `logs.<region>.amazonaws.com` permission to invoke it fails `PutSubscriptionFilter`, as it does in
  an account. The alternative would be a filter that silently drops every event. The resource policy
  is consulted again on every delivery, and a permission removed later stops delivery too.
- **What a Lambda function logged is delivered as well.** A subscription on `/aws/lambda/orders`
  picks up what that function wrote. A forwarder can be tested against a real handler's output.
- **Other destinations are refused.** A logical destination, which is how CloudWatch Logs reaches
  another account, raises `UnsupportedOperationException`.
- **A destination can name a version or an alias.** See
  [Subscribing a Lambda alias](#subscribing-a-lambda-alias).
- **Five filters per log group**, which is the AWS quota.

### Subscribing a Kinesis or Firehose stream

A stream takes a `roleArn` as well as a `destinationArn`. CloudWatch Logs assumes the role to call
`kinesis:PutRecord` or `firehose:PutRecord`. The role has to trust `logs.amazonaws.com`, and the
caller putting the filter needs `iam:PassRole` on it.

```typescript sim-logs-subscription-stream
/**
 * Delivering log events to a simulated Kinesis stream.
 */

import { gunzipSync } from "node:zlib";

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutSubscriptionFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateStreamCommand,
  GetRecordsCommand,
  GetShardIteratorCommand,
} from "@aws-sdk/client-kinesis";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";
const logStreamName = "web-1";
const streamArn = `arn:aws:kinesis:${simAws.defaultRegionName}:${simAws.defaultAccountId}:stream/order-logs`;

await simAws
  .kinesis()
  .createStream(
    new CreateStreamCommand({ StreamName: "order-logs", ShardCount: 1 }),
  );

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "LogsToKinesis",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "logs.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "LogsToKinesis",
    PolicyName: "PutRecords",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "kinesis:PutRecord",
        Resource: streamArn,
      },
    }),
  }),
);

await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));
await simAws.logs().putSubscriptionFilter(
  new PutSubscriptionFilterCommand({
    logGroupName,
    filterName: "to-kinesis",
    filterPattern: "",
    destinationArn: streamArn,
    roleArn: Role.Arn,
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [{ timestamp: simAws.now().getTime(), message: "order placed" }],
  }),
);
await simAws.backgroundTasksComplete();

const { ShardIterator } = await simAws.kinesis().getShardIterator(
  new GetShardIteratorCommand({
    StreamName: "order-logs",
    ShardId: "shardId-000000000000",
    ShardIteratorType: "TRIM_HORIZON",
  }),
);
const { Records } = await simAws
  .kinesis()
  .getRecords(new GetRecordsCommand({ ShardIterator }));

// The record holds gzipped JSON, with no base64 around it.
for (const record of Records) {
  console.log(gunzipSync(record.Data).toString());
}
```

`distribution` decides the partition key. `ByLogStream` is the default and uses the log stream's
name, up to the 256 characters Kinesis takes. `Random` gives each record a key of its own. Firehose has no shards and takes no notice of
it.

`PutSubscriptionFilter` refuses a stream that is missing, a role CloudWatch Logs cannot assume and a
role that may not write to the stream. Every delivery asks again.

### Deploying a subscription filter

`AWS::Logs::SubscriptionFilter` deploys through the same operation, and `Ref` returns the filter's
name. A filter without a `FilterName` is named after the stack and the logical ID.

```typescript sim-cfn-logs-subscription-filter
/**
 * Deploying a subscription filter from a template.
 */

import { DescribeSubscriptionFiltersCommand } from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";

await simAws.cloudFormation().deployTemplate({
  stackName: "orders",
  template: {
    Resources: {
      OrderLogStream: {
        Type: "AWS::Kinesis::Stream",
        Properties: { ShardCount: 1 },
      },
      LogsToKinesis: {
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
              PolicyName: "PutRecords",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Effect: "Allow",
                    Action: "kinesis:PutRecord",
                    Resource: { "Fn::GetAtt": ["OrderLogStream", "Arn"] },
                  },
                ],
              },
            },
          ],
        },
      },
      OrderLogs: {
        Type: "AWS::Logs::LogGroup",
        Properties: { LogGroupName: logGroupName },
      },
      OrderErrors: {
        Type: "AWS::Logs::SubscriptionFilter",
        Properties: {
          LogGroupName: { Ref: "OrderLogs" },
          FilterPattern: "ERROR",
          DestinationArn: { "Fn::GetAtt": ["OrderLogStream", "Arn"] },
          RoleArn: { "Fn::GetAtt": ["LogsToKinesis", "Arn"] },
        },
      },
    },
  },
});

const { subscriptionFilters } = await simAws
  .logs()
  .describeSubscriptionFilters(
    new DescribeSubscriptionFiltersCommand({ logGroupName }),
  );

console.log(subscriptionFilters?.[0]?.filterPattern); // ERROR
```

A filter whose destination or pattern Yulin has no implementation for is skipped, and the rest of
the stack deploys. `stack.skippedResources` says which it was. `ApplyOnTransformedLogs`,
`FieldSelectionCriteria` and `EmitSystemFields` are recorded as ignored properties.

### Subscribing a Lambda alias

A `destinationArn` can carry a version number or an alias name on the end, and matched events go to
the version that qualifier names. The grant is made on the same qualifier:

```typescript sim-logs-subscription-alias
/**
 * Delivering matched log events to a simulated Lambda alias.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutSubscriptionFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  AddPermissionCommand,
  CreateAliasCommand,
  CreateFunctionCommand,
  PublishVersionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();
const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/19/[$LATEST]0f7c1a";
const trackerArn = `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}:function:error-tracker`;

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "error-tracker",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/TrackerRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => {
        console.log(context.functionVersion); // "1", the version behind `live`

        return "recorded";
      }),
    },
  }),
);
await simAws.backgroundTasksComplete();

const published = await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "error-tracker" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "error-tracker",
    Name: "live",
    FunctionVersion: published.Version,
  }),
);

await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "error-tracker",
    Qualifier: "live",
    StatementId: "logs",
    Action: "lambda:InvokeFunction",
    Principal: `logs.${simAws.defaultRegionName}.amazonaws.com`,
  }),
);

await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

await simAws.logs().putSubscriptionFilter(
  new PutSubscriptionFilterCommand({
    logGroupName,
    filterName: "errors-to-tracker",
    filterPattern: "ERROR",
    destinationArn: `${trackerArn}:live`,
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: simAws.now().getTime(),
        message: "ERROR order has no items",
      },
    ],
  }),
);

await simAws.backgroundTasksComplete();
```

A qualifier naming no version and no alias is refused where the filter is put, the way a missing
function is. `UpdateAlias` moves what the filter reaches, and the filter stays as it is.

## Metric filters

A metric filter converts matching log events into CloudWatch metric datapoints. An alarm can then
watch the metric without application code calling `PutMetricData`.

```typescript sim-logs-metric-filter
/**
 * Counting matching log lines into a CloudWatch metric.
 */

import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutMetricFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/30/[$LATEST]0f7c1a";
const startedAt = new Date("2026-08-30T09:00:00Z");

await simAws.clock().setTo(startedAt);
await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

await simAws.logs().putMetricFilter(
  new PutMetricFilterCommand({
    logGroupName,
    filterName: "handler-errors",
    filterPattern: "ERROR",
    metricTransformations: [
      {
        metricNamespace: "Orders",
        metricName: "HandlerErrors",
        metricValue: "1",
        unit: "Count",
      },
    ],
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      { timestamp: startedAt.getTime(), message: "INFO starting" },
      { timestamp: startedAt.getTime(), message: "ERROR order has no items" },
    ],
  }),
);

// Publication happens after the write is answered, as it does in an account.
await simAws.backgroundTasksComplete();

const statistics = new GetMetricStatisticsCommand({
  Namespace: "Orders",
  MetricName: "HandlerErrors",
  StartTime: startedAt,
  EndTime: new Date(startedAt.getTime() + 60_000),
  Period: 60,
  Statistics: ["Sum"],
});
const counted = await simAws.cloudWatch().getMetricStatistics(statistics);

// 1. The ERROR line counted and the INFO line did not.
console.log(counted.Datapoints?.[0]?.Sum);
```

Datapoints go in through the same `PutMetricData` an ordinary caller uses, into the CloudWatch of the log group's own Account and Region. A datapoint is stamped from the simulation's clock at the instant the event was written.

A transformation carrying a `defaultValue` publishes that value once for a minute that took log events and matched none of them. That is how real CloudWatch Logs keeps a metric reporting through a quiet stretch. A minute a match landed in publishes the match alone. A transformation with no default value publishes nothing for a minute it matched nothing in, and the metric is then left with no datapoint at all over that stretch.

A transformation carrying dimensions cannot also carry a `defaultValue`, and one carrying both is refused. Real CloudWatch Logs allows one or the other, because a default would have to be reported against every dimension value the filter has ever seen.

`DescribeLogGroups` reports how many filters a group has as `metricFilterCount`. `DescribeMetricFilters` takes an optional `logGroupName`. A request naming none, and giving a `metricNamespace` and `metricName`, finds every filter in the Region writing to that metric.

### Publishing a value from the log event

A `metricValue` may name a field of the matched event. A JSON pattern reads `$.latency`, and a
space-delimited one reads `$bytes` by name. A column without a name is read by position, as `$4`. A dimension's value always names a
field, and CloudWatch Logs takes dimensions with those two kinds of pattern only.

```typescript sim-logs-metric-filter-field-value
/**
 * Publishing a latency out of a JSON log line, by route.
 */

import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutMetricFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";
const logStreamName = "web-1";
const startedAt = new Date("2026-08-30T09:00:00Z");

await simAws.clock().setTo(startedAt);
await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

await simAws.logs().putMetricFilter(
  new PutMetricFilterCommand({
    logGroupName,
    filterName: "latency",
    filterPattern: "{ $.latency = * }",
    metricTransformations: [
      {
        metricNamespace: "Orders",
        metricName: "Latency",
        metricValue: "$.latency",
        dimensions: { Route: "$.route" },
      },
    ],
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: startedAt.getTime(),
        message: JSON.stringify({ route: "/orders", latency: 120 }),
      },
    ],
  }),
);
await simAws.backgroundTasksComplete();

const statistics = new GetMetricStatisticsCommand({
  Namespace: "Orders",
  MetricName: "Latency",
  Dimensions: [{ Name: "Route", Value: "/orders" }],
  StartTime: startedAt,
  EndTime: new Date(startedAt.getTime() + 60_000),
  Period: 60,
  Statistics: ["Maximum"],
});
const measured = await simAws.cloudWatch().getMetricStatistics(statistics);

console.log(measured.Datapoints?.[0]?.Maximum); // 120
```

A dimension the event has no value for is left off the datapoint. A matched event with no number at
the `metricValue` publishes nothing, and `simAws.logs().metricPublicationFailures` records it.

### A namespace CloudWatch refuses

A filter whose namespace begins `AWS/` is taken, because CloudWatch Logs takes one. The publication is then refused by `PutMetricData`, which reserves those namespaces exactly as real CloudWatch does. The refusal lands on `simAws.logs().metricPublicationFailures` rather than failing the write that produced it, so a filter writing nowhere is something a test can assert on.

### Declaring a metric filter in a template

`AWS::Logs::MetricFilter` deploys through the same `PutMetricFilter`, so a stack's own alarm reads a metric its own log group produced.

```typescript sim-cfn-logs-metric-filter
/**
 * Deploying a metric filter and an alarm over the metric it writes.
 */

import { DescribeAlarmsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateLogStreamCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/aws/lambda/orders";
const logStreamName = "2026/08/30/[$LATEST]0f7c1a";

await simAws.clock().setTo(new Date("2026-08-30T09:00:00Z"));

await simAws.cloudFormation().deployTemplate({
  stackName: "orders",
  template: {
    Resources: {
      OrdersLogs: {
        Type: "AWS::Logs::LogGroup",
        Properties: { LogGroupName: logGroupName },
      },
      OrdersErrors: {
        Type: "AWS::Logs::MetricFilter",
        Properties: {
          LogGroupName: { Ref: "OrdersLogs" },
          FilterName: "handler-errors",
          FilterPattern: '{ $.level = "ERROR" }',
          MetricTransformations: [
            {
              MetricNamespace: "Orders",
              MetricName: "HandlerErrors",
              MetricValue: "1",
              Dimensions: [{ Key: "service", Value: "$.service" }],
            },
          ],
        },
      },
      OrdersFailing: {
        Type: "AWS::CloudWatch::Alarm",
        Properties: {
          AlarmName: "OrdersFailing",
          Namespace: "Orders",
          MetricName: "HandlerErrors",
          Dimensions: [{ Name: "service", Value: "orders" }],
          Statistic: "Sum",
          Period: 60,
          EvaluationPeriods: 3,
          DatapointsToAlarm: 1,
          Threshold: 0,
          ComparisonOperator: "GreaterThanThreshold",
          TreatMissingData: "notBreaching",
        },
      },
    },
  },
});

await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));
await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: simAws.clock().now().getTime(),
        message: JSON.stringify({ level: "ERROR", service: "orders" }),
      },
    ],
  }),
);

await simAws.backgroundTasksComplete();
await simAws.clock().advanceBy({ minutes: 2 });

const { MetricAlarms } = await simAws
  .cloudWatch()
  .describeAlarms(new DescribeAlarmsCommand({ AlarmNames: ["OrdersFailing"] }));

// ALARM. One log line drove it, with nothing publishing a metric by hand.
console.log(MetricAlarms?.[0]?.StateValue);
```

`Ref` returns the filter name, and a filter with no `FilterName` is named after the stack and the logical ID. `Dimensions` is a list of `Key` and `Value` pairs in a template and a map through the SDK, and both reach the same filter. Deleting the stack takes the filter with the log group.

## Embedded Metric Format

A log event containing an Embedded Metric Format (EMF) document publishes its declared metrics.
AWS Lambda Powertools uses this path. It writes EMF to standard output instead of calling the
CloudWatch API.

```typescript sim-logs-embedded-metric-format
/**
 * Reading a Powertools style metric out of what a handler printed.
 */

import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/aws/lambda/user";
const logStreamName = "2026/08/30/[$LATEST]0f7c1a";
const startedAt = new Date("2026-08-30T09:00:00Z");

await simAws.clock().setTo(startedAt);
await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

// The document Powertools writes to stdout. The metadata names the namespace,
// the dimension set and the metric, and the body carries the values.
const document = JSON.stringify({
  _aws: {
    Timestamp: startedAt.getTime(),
    CloudWatchMetrics: [
      {
        Namespace: "ChineseBoost",
        Dimensions: [["service"]],
        Metrics: [{ Name: "UserRequestFailed", Unit: "Count" }],
      },
    ],
  },
  service: "user",
  UserRequestFailed: 1,
});

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [{ timestamp: startedAt.getTime(), message: document }],
  }),
);

await simAws.backgroundTasksComplete();

const statistics = new GetMetricStatisticsCommand({
  Namespace: "ChineseBoost",
  MetricName: "UserRequestFailed",
  Dimensions: [{ Name: "service", Value: "user" }],
  StartTime: startedAt,
  EndTime: new Date(startedAt.getTime() + 300_000),
  Period: 300,
  Statistics: ["Sum"],
});
const counted = await simAws.cloudWatch().getMetricStatistics(statistics);

// 1. The metric came out of the log line, with nothing calling PutMetricData.
console.log(counted.Datapoints?.[0]?.Sum);
```

A bound Lambda handler needs none of this written by hand. Its output already reaches `/aws/lambda/<name>`. A handler bundling Powertools therefore counts through the same path a deployed one does, and invoking it can drive an alarm over the metric to a state change.

`_aws.CloudWatchMetrics[].Dimensions` is a list of dimension key lists, and each inner list is one whole dimension set. A document declaring two sets publishes each of its metrics once per set, which is what makes them separate identities in CloudWatch. A metric whose value is a list of numbers publishes one datapoint per value.

The timestamp comes from `_aws.Timestamp`, read as milliseconds, and from the instant CloudWatch Logs took the event where the document carries none. A handler running inside a simulated Lambda reads the simulation's clock. A Powertools document therefore stamps itself in simulated time without being told to.

### What is left alone, and what is recorded

A log event is read as a document only where it parses as JSON, comes out as an object, and carries usable `_aws` metadata. Anything else is stored and left alone. A log group is full of lines that were never metrics, and treating a parse failure as an error would make the common case the noisy one.

Three things go on `simAws.logs().metricPublicationFailures` rather than passing quietly. A metric the metadata declares and the document body carries no number under, a metric asking for `StorageResolution: 1`, which simulated CloudWatch has no period short enough for, and a directive that asked for dimensions and got no usable set of them.

A dimension set is accepted or dropped as a whole. Yulin drops a set when the body lacks one of its
keys or a value has a type other than string. Publishing only part of the set would create the wrong
metric identity. A directive without a usable set produces no datapoint.

Each entry on the ledger names its `source`, which is `{ kind: "metricFilter", filterName }` or `{ kind: "embeddedMetricFormat" }`. The two are told apart by kind rather than by name, because a metric filter may be called anything.

## Permissions

Every operation goes through simulated IAM. An operation on a named log group authorizes against
that group's ARN with the trailing `:*`. That is the form CloudWatch Logs policies are written in.
Granting `logs:PutLogEvents` on a group grants it on the streams inside, and the wildcard is what
covers them. A policy naming `log-group:/aws/lambda/orders` without it reaches no stream here,
exactly as on real AWS.

`DescribeLogGroups` names no particular group. It authorizes against every log group in the account
and region, and a policy scoped to one group cannot describe them all.

A Stack deploying the three delivery Resource types authorizes the actions CloudFormation names.
Each handler reads its own resource back before it writes. `AWS::Logs::DeliverySource` therefore
needs `logs:GetDeliverySource` alongside `logs:PutDeliverySource`, and the destination and the
delivery need `logs:GetDeliveryDestination` and `logs:GetDelivery` the same way. The `Describe` actions cover
the three listing operations an SDK caller reaches, and a deployment goes near none of them. A
CloudFormation execution Role therefore carries the same policy here that a real deploy of the
template needs.

A delivery source over a CloudFront distribution takes one CloudFront permission on top of those.
CloudWatch Logs checks the caller for `cloudfront:AllowVendedLogDeliveryForResource` against the
distribution's ARN as the source is put, and a caller holding every `logs:` action and no CloudFront
permission is refused. A policy naming another distribution is refused the same way. A delivery
source over a resource of any other service asks for nothing outside `logs:`.

```typescript sim-logs-permissions
/**
 * A simulated IAM policy allowing a Role to write one function's logs.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;
const logGroupName = "/aws/lambda/orders";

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
    PolicyName: "WriteOwnLogs",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents",
        ],
        // The trailing wildcard covers the streams inside the group.
        Resource: `arn:aws:logs:${regionName}:${accountId}:log-group:${logGroupName}:*`,
      },
    }),
  }),
);

const asRole = { caller: { kind: "arn", arn: role.Role.Arn } } as const;

await simAws
  .logs()
  .createLogGroup(new CreateLogGroupCommand({ logGroupName }), asRole);
await simAws.logs().createLogStream(
  new CreateLogStreamCommand({
    logGroupName,
    logStreamName: "2026/08/16/[$LATEST]0f7c1a",
  }),
  asRole,
);

console.log(simAws.logs().findLogGroup(logGroupName)?.logGroupArn);
```

## Tagging a log group

`CreateLogGroup` takes `tags`, and `TagResource`, `UntagResource` and `ListTagsForResource` change
and read them afterwards. Each names the group by its ARN, with or without the trailing `:*`. Log
groups are the only CloudWatch Logs resources whose tags are simulated, so an ARN naming anything
else is refused as `InvalidParameterException`, and a group that is not there is
`ResourceNotFoundException`.

A tag key runs from 1 to 128 characters and a value to 256 (Unicode letters, digits and spaces, and
`_ . : / = + - @`). A key under the reserved `aws:` prefix is refused as
`InvalidParameterException`. A group holds at most 50 tags, and a request that would leave it
holding more is `TooManyTagsException`. A refused request leaves the tags as they were.

A request on a log group, or on a stream inside one, carries the group's tags to IAM as
`aws:ResourceTag/<key>`. `CreateLogGroup` and `TagResource` carry the tags they set as
`aws:RequestTag/<key>` and their keys as `aws:TagKeys`, and `UntagResource` carries the keys it
removes as `aws:TagKeys`. Creating a group with tags needs `logs:TagResource` as well as
`logs:CreateLogGroup`, or the older `logs:TagLogGroup`, which CloudWatch Logs still accepts in its
place. `logs:TagResource`, `logs:UntagResource` and `logs:ListTagsForResource` authorize against the
group's ARN without the trailing `:*`, as the CloudWatch Logs reference says a policy names them.
Every other log group action authorizes against the ARN with it.

The older `TagLogGroup`, `UntagLogGroup` and `ListTagsLogGroup` name a log group by its name and
change the same tags. Each is an IAM action of its own.

```typescript sim-logs-tags
/**
 * Tagging a log group and deciding a request on its tags.
 */

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({
  defaultAccountId: "123456789012",
  defaultRegionName: "eu-west-2",
});
const resourceArn = "arn:aws:logs:eu-west-2:123456789012:log-group:/orders/app";

await simAws.logs().createLogGroup(
  new CreateLogGroupCommand({
    logGroupName: "/orders/app",
    tags: { team: "orders" },
  }),
);

await simAws
  .logs()
  .tagResource(
    new TagResourceCommand({ resourceArn, tags: { stage: "test" } }),
  );

const listed = await simAws
  .logs()
  .listTagsForResource(new ListTagsForResourceCommand({ resourceArn }));

console.log(listed.tags); // { team: 'orders', stage: 'test' }

await simAws.iam().createRole({
  input: {
    RoleName: "OrdersLogger",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: "arn:aws:iam::123456789012:root" },
        Action: "sts:AssumeRole",
      },
    }),
  },
});

await simAws.iam().putRolePolicy({
  input: {
    RoleName: "OrdersLogger",
    PolicyName: "LogToOwnTeam",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "logs:CreateLogStream",
        Resource: "*",
        Condition: { StringEquals: { "aws:ResourceTag/team": "orders" } },
      },
    }),
  },
});

await simAws.logs().createLogStream(
  new CreateLogStreamCommand({
    logGroupName: "/orders/app",
    logStreamName: "one",
  }),
  {
    caller: {
      kind: "arn",
      arn: "arn:aws:iam::123456789012:role/OrdersLogger",
    },
  },
);

console.log(simAws.logs().findLogGroup("/orders/app")?.streams.length); // 1
```

## Through an intercepted SDK client

Application code that constructs its own `CloudWatchLogsClient` reaches the simulator through SDK
interception, with the code under test unchanged.

```typescript sim-logs-sdk-interception
/**
 * Reaching simulated CloudWatch Logs through an intercepted SDK client.
 */

import {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  DescribeLogGroupsCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimSdk } from "@kensio/yulin/sdk";

using simSdk = new SimSdk();
simSdk.intercept(CloudWatchLogsClient);

const client = new CloudWatchLogsClient({ region: "eu-west-2" });

await client.send(
  new CreateLogGroupCommand({ logGroupName: "/aws/lambda/orders" }),
);

const described = await client.send(new DescribeLogGroupsCommand({}));

// The ARN names the Region the client was configured for.
console.log(described.logGroups?.[0]?.logGroupArn);
```

## Limitations

- **Expired events go at once.** Real CloudWatch Logs deletes an event up to 72 hours after it
  expires.
- **Filter pattern cases AWS leaves undocumented.** `!=` on a JSON property the event lacks does not
  match. A boolean is compared with `IS` only. `<` and `>` read a JSON number, and a string holding
  digits is no number. The message after `Invalid filter pattern` is Yulin's own.
- **A metric filter with too many dimension values.** CloudWatch Logs may disable one that generates
  1,000 different name and value pairs. Yulin goes on publishing.
- **How far back a `defaultValue` looks.** A filter remembers the most recent minute it matched
  something in. A later write into that same minute publishes no default over the top, and a write
  landing in an earlier minute a match was already seen in does publish one. Events
  arrive in time order in a simulation, so this shows up only where a test writes into the past.
- **Logical destinations and OpenTelemetry endpoints on a subscription filter.** Refused by
  `PutSubscriptionFilter`, and skipped in a template.
- **The control message CloudWatch Logs sends a stream.** An account puts a record with a
  `messageType` of `CONTROL_MESSAGE` on a stream to check it can be reached. Yulin checks the role's
  permissions and writes nothing. A consumer that has to skip control messages needs one put there
  by its test.
- **How a stream destination is refused.** The error names are the documented ones. The wording of
  the messages is Yulin's own.
- **EMF arriving by any route other than a log event.** The document has to reach a log group to be
  read, which is how it reaches CloudWatch in an account.
- **`ApplyOnTransformedLogs` and `EmitSystemFieldDimensions` on a metric filter.** Recorded as
  ignored properties. Log transformers are absent.
- **Delivery resources store configuration only.** A delivery records that a source was joined to a destination
  and how the records would be written. No access log file ever reaches the bucket.
- **Delivery resource tags and cross-account delivery.** `PutDeliverySource`,
  `PutDeliveryDestination` and `CreateDelivery` refuse tags outright. `DeliveryDestinationPolicy` in
  a template is recorded as an ignored property.
- **An `=` in a suffix path with Hive compatible paths off.** Taken. Whether real CloudWatch Logs
  takes one is unverified. A path hand-rolling its own partition keys without the option is left
  alone here, and refused with the option on.
- **Log types for services other than CloudFront.** Yulin accepts any `logType` for resources other
  than distributions because the valid set varies by service.
- **Logs Insights, export tasks, encryption and data protection policies.** Absent. `kmsKeyId` on
  `CreateLogGroup` is refused outright. A property cannot look set here and behave differently in an
  account.
- **Tags on anything but a log group.** Destinations, deliveries and the rest hold none.
- **Cross-account observability.** A `logGroupIdentifier` naming a log group in another account or
  region is `ResourceNotFoundException`.
- **Per-stream `storedBytes`.** Always zero, matching real CloudWatch Logs, which stopped reporting
  the figure per stream in 2019. `DescribeLogGroups` reports the bytes a group holds.
- **Log capture from a handler function reference.** Recorded through the process console and the
  process standard streams, both of which a test runner is free to replace. `console.trace` and
  `console.dir` reach the log group only where the host console passes them on to `process.stdout`.
  See the Lambda docs for the detail.
