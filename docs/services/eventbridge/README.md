# Simulated EventBridge

Yulin simulates Amazon EventBridge event buses, rules, targets and `PutEvents` for tests and local
development. Rules can match events, run on a simulated schedule, and deliver to other simulated
services. Event buses and rules are stored in memory, and simulated IAM authorizes every operation.

[EventBridge Scheduler](https://yulinsim.dev/services/scheduler/) is simulated separately. Import
EventBridge-specific types from `@kensio/yulin/eventbridge`.

## Putting an event onto a bus

```typescript sim-event-bridge-put-events
/**
 * Putting an event onto the default event bus.
 */

import { PutEventsCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const events = simAws.eventBridge();

const output = await events.putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1", total: 4200 }),
      },
    ],
  }),
);

console.log(output.FailedEntryCount); // 0
console.log(output.Entries?.[0]?.EventId !== undefined); // true
```

Every account and region has a `default` bus without one being created, and an entry that names no
bus goes to it. A request carries between one and ten entries, and they are independent. Each may
name a different bus, and one that fails leaves the others alone.

`Detail`, `DetailType` and `Source` are all optional in the API model, and all three are needed for
EventBridge to take an entry. An entry missing one fails on its own, with the rest of the request
going through. A request in which no entry carries all three fails outright.

The size limit applies to the whole request. The entries together come to less than 1 MB, measured
the way AWS measures them, where a `Time` counts as 14 bytes and `Source`, `DetailType`, `Detail`
and each `Resources` entry count as the length of their UTF-8 forms.

## Creating an event bus

```typescript sim-event-bridge-create-bus
/**
 * Creating a custom event bus and putting an event onto it.
 */

import {
  CreateEventBusCommand,
  DescribeEventBusCommand,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const events = simAws.eventBridge();

const created = await events.createEventBus(
  new CreateEventBusCommand({ Name: "orders" }),
);

console.log(created.EventBusArn);
// "arn:aws:events:us-east-1:888888888888:event-bus/orders"

await events.putEvents(
  new PutEventsCommand({
    Entries: [
      {
        EventBusName: "orders",
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
      },
    ],
  }),
);

const described = await events.describeEventBus(
  new DescribeEventBusCommand({ Name: "orders" }),
);

console.log(described.Name); // "orders"
```

A bus ARN is `arn:aws:events:<region>:<account-id>:event-bus/<name>`. Unlike an SNS topic ARN it
carries a resource type. An IAM policy naming a bus has the `event-bus/` in it.

A bus name is up to 256 characters of letters, numbers, full stops, hyphens and underscores.
Creating one that already exists is refused with `ResourceAlreadyExistsException`, which includes
`default`, since that bus is always there. That differs from SNS `CreateTopic`, which answers a
repeated create with the existing topic.

`DescribeEventBus` takes a name or a bus ARN, and describes the default bus when the request names
neither. `ListEventBuses` reports the default bus alongside the custom ones, narrowed by
`NamePrefix` and paged by `Limit` and `NextToken`.

`DeleteEventBus` frees the name at once, ready to be reused straight away. Deleting a bus that was
never there succeeds. The default bus stays.

## Events put onto an unknown bus

An event put onto a bus that was never created **succeeds**:

```typescript sim-event-bridge-missing-bus
/**
 * An event put onto a bus that does not exist is accepted and dropped.
 */

import { PutEventsCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const output = await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        EventBusName: "odrers", // A typo, and nothing says so.
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
      },
    ],
  }),
);

console.log(output.FailedEntryCount); // 0
console.log(output.Entries?.[0]?.EventId !== undefined); // true
```

AWS also accepts and drops an event sent to a bus that does not exist. The entry is not counted as a
failure, so check the bus name when `PutEvents` succeeds but no rule runs.

## Inspecting what a bus received

Real EventBridge keeps no events, and there is no API for reading them back. For tests,
`eventsOn(...)` reports what a bus received, in arrival order. It is a simulator accessor and not a
simulated API. No SDK command builds its answer from it.

```typescript sim-event-bridge-inspecting-events
/**
 * Asserting on the envelope EventBridge built from an entry.
 */

import { PutEventsCommand } from "@aws-sdk/client-eventbridge";

import { SimAws, SimFixedClock } from "@kensio/yulin";

const simAws = new SimAws({
  defaultAccountId: "111111111111",
  defaultRegionName: "eu-west-2",
  clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
});

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
        Resources: ["arn:aws:s3:::orders"],
      },
    ],
  }),
);

const [event] = simAws.eventBridge().eventsOn("default");

console.log(event?.toEnvelope());
// {
//   version: "0",
//   id: "0f2c...",
//   "detail-type": "OrderPlaced",
//   source: "orders.service",
//   account: "111111111111",
//   time: "2026-07-26T09:00:00Z",
//   region: "eu-west-2",
//   resources: ["arn:aws:s3:::orders"],
//   detail: { orderId: "order-1" },
// }
```

The envelope is the shape a rule matches against and a target receives. An entry that names no
`Time` is stamped from the simulation's own clock, giving a test with a fixed clock a predictable
timestamp. The timestamp is written to the second, as real EventBridge writes it.

## Matching events with rules

A rule watches one bus and matches events against an event pattern.

```typescript sim-event-bridge-rules
/**
 * A rule matching order events on a bus.
 */

import { PutEventsCommand, PutRuleCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const events = simAws.eventBridge();

await events.putRule(
  new PutRuleCommand({
    Name: "large-orders",
    EventPattern: JSON.stringify({
      source: ["orders.service"],
      "detail-type": ["OrderPlaced"],
      detail: { total: [{ numeric: [">=", 1000] }] },
    }),
  }),
);

await events.putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1", total: 4200 }),
      },
    ],
  }),
);

const [receipt] = events.receiptsOn("default");

console.log(receipt?.matchedRuleNames); // ["large-orders"]
```

A rule name is up to 64 characters, shorter than a bus name, and it is unique within one bus and not
within the account. A rule ARN on the default bus is
`arn:aws:events:<region>:<account>:rule/<name>`, and a rule on a custom bus carries the bus as well,
as `rule/<bus>/<name>`.

`PutRule` creates or updates a rule. An update replaces the stored rule instead of merging fields,
so omitting the description clears it.

`DisableRule` stops a rule matching, and `EnableRule` starts it again. A rule that was off picks up
from the next event and leaves what it missed behind. `DeleteRule` on a rule that was never there
succeeds. `DeleteEventBus` refuses a bus that still has rules on it.

`receiptsOn(...)` is a simulator accessor. It reports what a bus received and which rules each event
matched. A test can assert on routing before there are targets to watch.

## Event patterns

A pattern has the same shape as the events it matches. Every key of a pattern has to match, making
the keys an "and". A field's conditions are written as a list, and any one matching is enough,
making the list an "or".

Supported conditions:

| Condition                      | Written as                                               |
| ------------------------------ | -------------------------------------------------------- |
| Exact value, or any of several | `"source": ["orders.service", "billing.service"]`        |
| Nested field                   | `"detail": { "customer": { "tier": ["gold"] } }`         |
| Begins with                    | `"time": [{ "prefix": "2026-07-26" }]`                   |
| Ends with                      | `"FileName": [{ "suffix": ".png" }]`                     |
| Equals, ignoring case          | `"source": [{ "equals-ignore-case": "Orders.Service" }]` |
| Anything but                   | `"state": [{ "anything-but": ["stopped", "failed"] }]`   |
| Anything but a shape           | `"state": [{ "anything-but": { "prefix": "init" } }]`    |
| Wildcard                       | `"key": [{ "wildcard": "uploads/*.png" }]`               |
| IP address range               | `"sourceIp": [{ "cidr": "10.0.0.0/24" }]`                |
| Numeric, and ranges            | `"total": [{ "numeric": [">", 0, "<=", 5000] }]`         |
| Field is or is not there       | `"refundId": [{ "exists": false }]`                      |

Values are compared by type. The string `"5"` in a pattern does not match the number `5` in an
event. `null` and the empty string are values like any other. Where the event carries a list for a
field, the pattern matches when the two lists overlap, and a pattern naming one ARN then matches an
event whose `resources` names several. `exists` is about the field and not its members, and a field
carrying an empty list still exists.

A nested pattern also looks inside a list of objects, such as the `findings` of a Security Hub event.
One object in the list has to satisfy the whole nested pattern:

```json
{
  "detail": {
    "findings": {
      "Severity": { "Label": ["HIGH"] },
      "Workflow": { "Status": ["NEW"] }
    }
  }
}
```

A high severity finding and a different new one do not match together. The AWS documentation leaves
this case out. Yulin follows [`aws/event-ruler`](https://github.com/aws/event-ruler), the matcher AWS
publishes.

`exists` works on leaf nodes only. A field holding an object is absent to it, and so is any field
inside an object the event does not have.

Inside a list of objects, the answer to `{ "exists": false }` depends on the names of the keys. Keys
are matched in alphabetical order. Once a key has matched in one object, `exists` asks about that
object. Before then it asks about every object in the list. For the list
`[{ "id": 1, "gift": true, "note": "x" }, { "id": 2 }]`:

| Nested pattern                                 | Matches | Reason                                    |
| ---------------------------------------------- | ------- | ----------------------------------------- |
| `{ "id": [2], "note": [{ "exists": false }] }` | Yes     | `id` picks the second object first        |
| `{ "id": [2], "gift": [{ "exists": false }] }` | No      | `gift` comes first, and one object has it |

`prefix` and `suffix` compare regardless of case when written with a nested `equals-ignore-case`,
as in `[{ "prefix": { "equals-ignore-case": "us-" } }]`.

`$or` sits where a field name would and lists two or more patterns for the same object. The object
matches when any one of them does, alongside every other key beside the `$or`. A pattern whose
`$or` lists make over 1,000 combinations is refused.

`anything-but` takes strings or numbers, or one nested `prefix`, `suffix`, `equals-ignore-case` or
`wildcard` holding a string or a list of strings. A list mixing strings and numbers is refused.

An asterisk in a `wildcard` stands for any run of characters. `\*` is a literal asterisk and `\\` a
literal backslash (each backslash is doubled again inside JSON). Two asterisks together are refused.
`cidr` takes an IPv4 or IPv6 range, and an event value that is not an IP address matches no range.

## Testing a pattern without a rule

`TestEventPattern` answers whether one event matches one pattern, creating no rule:

```typescript sim-event-bridge-test-pattern
/**
 * Checking a pattern against an event before writing a rule with it.
 */

import { TestEventPatternCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const { Result } = await simAws.eventBridge().testEventPattern(
  new TestEventPatternCommand({
    EventPattern: JSON.stringify({
      detail: { total: [{ numeric: [">=", 1000] }] },
    }),
    Event: JSON.stringify({
      source: "orders.service",
      "detail-type": "OrderPlaced",
      detail: { orderId: "order-1", total: 4200 },
    }),
  }),
);

console.log(Result); // true
```

This is the quickest way to find out why a rule stays quiet, and a pattern this simulation cannot
evaluate is refused here exactly as `PutRule` refuses it.

## Sending matched events to targets

A rule sends every event it matches to each of its targets. A target is one of these simulated
resources, named by its ARN:

| Target                    | What the rule does                                                            |
| ------------------------- | ----------------------------------------------------------------------------- |
| Lambda function           | Invokes it with the event as its payload                                      |
| SQS queue                 | Sends the event as a message body                                             |
| SNS topic                 | Publishes the event as a message                                              |
| Step Functions machine    | Starts an execution with the event as its input                               |
| Kinesis stream            | Puts the event as a record                                                    |
| Firehose stream           | Puts the event as a record                                                    |
| CloudWatch Logs log group | Writes the event as a log event                                               |
| Another event bus         | Puts the event on that bus. See [other buses](#sending-events-to-another-bus) |
| ECS cluster               | Runs a task. See [running an ECS task](#running-an-ecs-task)                  |

```typescript sim-event-bridge-targets
/**
 * A rule sending order events to a queue.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const queueArn = "arn:aws:sqs:us-east-1:888888888888:orders";

const queue = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

// The queue's own policy is what admits EventBridge.
await simAws.sqs().setQueueAttributes(
  new SetQueueAttributesCommand({
    QueueUrl: queue.QueueUrl,
    Attributes: {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "events.amazonaws.com" },
            Action: "sqs:SendMessage",
            Resource: queueArn,
          },
        ],
      }),
    },
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [{ Id: "orders-queue", Arn: queueArn }],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
      },
    ],
  }),
);

// Delivery happens after PutEvents has answered, as it does on real AWS.
await simAws.backgroundTasksComplete();

const received = await simAws
  .sqs()
  .receiveMessage(new ReceiveMessageCommand({ QueueUrl: queue.QueueUrl }));

console.log(received.Messages?.length); // 1
```

A queue or topic target receives the event with no envelope around it. `SqsParameters` gives a queue
target its `MessageGroupId`, and `KinesisParameters` gives a stream target its `PartitionKeyPath`.
Either can be a JSON path into the event, such as `$.detail.orderId`. A stream target with no path
uses the event id as its partition key.

A rule has at most five targets, and a target id is unique within one rule. `PutTargets` replaces a
target of the same id, and never adds a second beside it. `RemoveTargets` reports an unknown id as a
failed entry and lets the request itself succeed. `DeleteRule` refuses a rule that still has targets,
whether or not the request carries `Force`.

`ListTargetsByRule` reports a rule's targets, and `ListRuleNamesByTarget` reports the rules of a bus
that send to one target ARN.

## Choosing what a target receives

A target receives the whole event unless it says otherwise. It can carry one of three settings:

- `Input` is fixed JSON, sent in place of the event.
- `InputPath` is a JSON path, and the target receives the part of the event it finds.
- `InputTransformer` builds new text from a template and values read out of the event.

```typescript sim-event-bridge-input-transformer
/**
 * A rule handing a function two fields of the event.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const scope = `${simAws.defaultRegionName}:${simAws.defaultAccountId}`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "notify",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/NotifyRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: unknown) => {
        console.log(event); // { order: "order-1", text: "Order order-1 is placed" }
      }),
    },
  }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "notify",
    StatementId: "events",
    Action: "lambda:InvokeFunction",
    Principal: "events.amazonaws.com",
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [
      {
        Id: "notify",
        Arn: `arn:aws:lambda:${scope}:function:notify`,
        InputTransformer: {
          InputPathsMap: { id: "$.detail.orderId", state: "$.detail.state" },
          InputTemplate: '{"order": <id>, "text": "Order <id> is <state>"}',
        },
      },
    ],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderChanged",
        Detail: JSON.stringify({ orderId: "order-1", state: "placed" }),
      },
    ],
  }),
);

await simAws.backgroundTasksComplete();
```

A variable outside a quoted string is written as JSON, with quotes around a string. A variable inside
one is written as bare text. The template can also use the variables EventBridge defines, which are
`<aws.events.rule-arn>`, `<aws.events.rule-name>`, `<aws.events.event.ingestion-time>`,
`<aws.events.event>` (the event with no `detail`) and `<aws.events.event.json>` (the whole event).

A variable whose path is missing from the event is written as empty text, and `{"order": <id>}` then
becomes invalid JSON. A function or a state machine takes only JSON. The delivery fails, and
[its failure](#reading-back-a-failed-delivery) carries the text that was built.

A log group target takes no `Input` or `InputPath`. Its template has a `timestamp` and a `message`,
and the log event is the message.

## What a target has to allow

A queue, topic or function target with no `RoleArn` is reached as the `events.amazonaws.com` service
principal, and its own resource policy decides.

- **A queue** needs `sqs:SendMessage` for `events.amazonaws.com` in its `Policy` attribute.
- **A topic** needs `sns:Publish` for `events.amazonaws.com` in its `Policy` attribute.
- **A function** needs an `AddPermission` grant of `lambda:InvokeFunction` to
  `events.amazonaws.com`.

A target with a `RoleArn` is reached as that role. The role has to trust `events.amazonaws.com`, and
its policies have to allow the action. State machine, Kinesis, Firehose and ECS targets always need
one:

| Target          | Action the role needs   |
| --------------- | ----------------------- |
| State machine   | `states:StartExecution` |
| Kinesis stream  | `kinesis:PutRecord`     |
| Firehose stream | `firehose:PutRecord`    |
| ECS cluster     | `ecs:RunTask`           |
| Event bus       | `events:PutEvents`      |

A log group target takes no `RoleArn`, and every log group admits a rule here.

The policy is consulted on every delivery, and never when the target is added. A permission taken
away afterwards stops delivery. Real EventBridge leaves it unchecked at `PutTargets` time too.

A target may be in another account or region of the same simulation. It is the target's own account
that decides. The policy lives with the target and is evaluated by that account's IAM, as it is on
real AWS. Both condition keys AWS documents for this work. `aws:SourceArn` carries the rule's ARN
and `aws:SourceAccount` carries the account the rule belongs to.

```typescript sim-event-bridge-cross-account
/**
 * A rule in one Account sending to a queue in another.
 */

const queuePolicy = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sqs:SendMessage",
      Resource: "arn:aws:sqs:us-east-1:222222222222:orders",
      Condition: {
        ArnLike: {
          "aws:SourceArn": "arn:aws:events:us-east-1:111111111111:rule/orders",
        },
      },
    },
  ],
};

console.log(JSON.stringify(queuePolicy).length > 0); // true
```

An event delivered across accounts still names the account it was put in, and never the target's.

## Sending events to another bus

A bus takes events from another account once its resource policy admits that account.
`PutPermission` adds one statement to the policy, or replaces the whole policy when the request
carries a `Policy`.

```typescript sim-event-bridge-bus-policy
/**
 * One Account putting an event on another Account's bus.
 */

import {
  CreateEventBusCommand,
  PutEventsCommand,
  PutPermissionCommand,
} from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const audit = simAws.account("222222222222").region("us-east-1").eventBridge();

const bus = await audit.createEventBus(
  new CreateEventBusCommand({ Name: "audit" }),
);

await audit.putPermission(
  new PutPermissionCommand({
    EventBusName: "audit",
    StatementId: "orders-account",
    Action: "events:PutEvents",
    Principal: "111111111111",
  }),
);

await simAws
  .account("111111111111")
  .region("us-east-1")
  .eventBridge()
  .putEvents(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: bus.EventBusArn,
          Source: "orders.service",
          DetailType: "OrderPlaced",
          Detail: JSON.stringify({ orderId: "order-1" }),
        },
      ],
    }),
  );

console.log(audit.eventsOn("audit")[0]?.account); // "111111111111"
```

A rule can forward what it matches by naming a bus ARN as its target. The bus can be in the same
account and region, or in another. The event keeps its id, and its `account` and `region` are still
the ones it was first put in. A forwarded event goes no further than the bus it was forwarded to. A
rule there that names a third bus records a failed delivery.

A policy statement can hold what it admits to one kind of event with `events:source` and
`events:detail-type`. For an event a rule forwarded, `aws:SourceArn` is the rule's ARN and
`aws:SourceAccount` is the account the rule is in.

`RemovePermission` takes one statement away, or all of them with `RemoveAllPermissions`.
`DescribeEventBus` and `ListEventBuses` report the policy.

## Sending to a Lambda version or alias

A function target ARN can carry a version number or an alias name on the end, and matched events go
to the version that qualifier names. The grant is made on the same qualifier:

```typescript sim-event-bridge-lambda-alias
/**
 * A rule sending order events to a Lambda alias, which runs the version it
 * points at.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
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
const functionArn = `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}:function:fulfilment`;

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "fulfilment",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/FulfilmentRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput((_event, context) => {
        console.log(context.functionVersion); // "1", the version behind `live`

        return "fulfilled";
      }),
    },
  }),
);

const published = await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "fulfilment" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "fulfilment",
    Name: "live",
    FunctionVersion: published.Version,
  }),
);

// The grant is made on the alias, which is the resource the target names.
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "fulfilment",
    Qualifier: "live",
    StatementId: "AllowEvents",
    Action: "lambda:InvokeFunction",
    Principal: "events.amazonaws.com",
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [{ Id: "fulfilment", Arn: `${functionArn}:live` }],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      { Source: "orders.service", DetailType: "OrderPlaced", Detail: "{}" },
    ],
  }),
);

await simAws.backgroundTasksComplete();
```

The qualifier is resolved on every delivery, so `UpdateAlias` moves what the rule reaches and the
target stays as it is. A target naming no version and no alias is recorded on
`simAws.eventBridge().deliveryFailures`, the way a missing function is. See
[reading back a failed delivery](#reading-back-a-failed-delivery).

## Running an ECS task

A target whose ARN names an ECS cluster runs a [simulated ECS](https://yulinsim.dev/services/ecs/) task instead of receiving
the event. `EcsParameters` says which task definition and how many tasks, and the target's `RoleArn`
is the role the rule runs it as, both of which real EventBridge requires for the same reasons.

```typescript sim-event-bridge-ecs-target
/**
 * A rule running an ECS task when an order event arrives.
 */

import {
  CreateClusterCommand,
  RegisterTaskDefinitionCommand,
} from "@aws-sdk/client-ecs";
import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ecs = simAws.ecs();
const imported: string[] = [];

await ecs.createCluster(new CreateClusterCommand({ clusterName: "orders" }));

ecs.bindContainer({
  family: "order-import",
  containerName: "app",
  run: () => {
    imported.push(process.env["ORDER_ID"] ?? "");
  },
});

await ecs.registerTaskDefinition(
  new RegisterTaskDefinitionCommand({
    family: "order-import",
    containerDefinitions: [{ name: "app", image: "order-import:1" }],
  }),
);

// The rule runs the task as this role, so the role trusts EventBridge and is
// allowed to run it.
await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "EventsRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "events.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "EventsRole",
    PolicyName: "RunImport",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: { Effect: "Allow", Action: "ecs:RunTask", Resource: "*" },
    }),
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [
      {
        Id: "order-import",
        Arn: "arn:aws:ecs:us-east-1:888888888888:cluster/orders",
        RoleArn: "arn:aws:iam::888888888888:role/EventsRole",
        EcsParameters: { TaskDefinitionArn: "order-import", TaskCount: 1 },
        // An ECS target's Input is the task's overrides, since a task has
        // nowhere to receive a payload.
        Input: JSON.stringify({
          containerOverrides: [
            {
              name: "app",
              environment: [{ name: "ORDER_ID", value: "order-1" }],
            },
          ],
        }),
      },
    ],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
      },
    ],
  }),
);

// The task runs after PutEvents has answered, as it does on real AWS.
await simAws.backgroundTasksComplete();

console.log(imported); // ["order-1"]
```

The target ARN names the cluster. An ARN naming anything else in ECS is refused when the target is
added. `EcsParameters` names the task definition, as a family, a `family:revision` or a full ARN,
and the same one `RunTask` would take.

An ECS target's `Input` is the task's overrides, because a task has nowhere to receive a payload. So
container environment variables are set the way the CDK sets them, with a `containerOverrides` list
naming the container. A target with no `Input` runs the task with no overrides, and the matched
event never reaches the container.

The role is the whole of the decision. It has to trust `events.amazonaws.com` in its
`AssumeRolePolicyDocument`, and it has to be allowed `ecs:RunTask` on the task definition revision
the target runs. A role that may not becomes a recorded
[delivery failure](#reading-back-a-failed-delivery), and the caller who put the event sees no error.

The trust policy may carry the condition AWS recommends against the confused deputy problem. The
rule's ARN is supplied as `aws:SourceArn` and the account it belongs to as `aws:SourceAccount`, the
same pair a queue or topic policy is conditioned on for the other target types. A role scoped to one
rule is assumable for that rule and for no other.

Which containers actually run is [simulated ECS](https://yulinsim.dev/services/ecs/)'s answer, and never the rule's. A
container with a binding runs its handler, and a container without one is recorded as not simulated.
A target naming a task definition with nothing bound therefore records a task that never started,
and the rule counts as delivered.

## Rules that fire on a schedule

A rule created with a `ScheduleExpression` in place of an event pattern fires on its own timing,
independently of anything put onto a bus. That timing is the simulation's clock. The rule fires when
a test advances simulated time to or past a due instant, and never otherwise. So a schedule that
takes an hour in production takes no time at all to test.

```typescript sim-event-bridge-scheduled-rules
/**
 * A scheduled rule invoking a function three times in three simulated hours.
 */

import { PutRuleCommand, PutTargetsCommand } from "@aws-sdk/client-eventbridge";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";

import { SimAws, SimFixedClock } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws({
  clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
});

const ranAt: string[] = [];

await simAws.lambda().createFunction({
  input: {
    FunctionName: "reconcile",
    Role: "arn:aws:iam::888888888888:role/ReconcileRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: { time: string }) => {
        ranAt.push(event.time);
        return { ok: true };
      }),
    },
  },
});

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "reconcile",
    StatementId: "events",
    Action: "lambda:InvokeFunction",
    Principal: "events.amazonaws.com",
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "hourly-reconciliation",
    ScheduleExpression: "rate(1 hour)",
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "hourly-reconciliation",
    Targets: [
      {
        Id: "reconcile",
        Arn: "arn:aws:lambda:us-east-1:888888888888:function:reconcile",
      },
    ],
  }),
);

// Three simulated hours later, the function has run three times.
await simAws.clock().advanceBy({ hours: 3 });

console.log(ranAt);
// [ '2026-07-26T10:00:00Z', '2026-07-26T11:00:00Z', '2026-07-26T12:00:00Z' ]
```

Firing is per due instant, and not per advance. Advancing an hour with a `rate(1 minute)` rule
invokes the target sixty times, at sixty distinct simulated timestamps, because that is what an hour
of that rule does. `advanceBy(...)` returns once every one of those firings and its deliveries have
settled, ready for the next line to assert.

A scheduled event carries the standard envelope with `source: "aws.events"`, `detail-type:
"Scheduled Event"` and an empty `detail`, and names the rule that fired in `resources`. Its `time`
is the instant the rule fell due rather than the instant the advance finished. That is the field AWS
advises scheduled handler code to read in place of the clock.

### Writing the schedule

`rate(<value> <unit>)` runs from the moment the rule was created. A `rate(1 day)` rule created at
half past nine falls due at half past nine. The unit is `minute`, `hour` or `day`, and has to agree
with its value. `rate(1 hour)` and `rate(5 hours)` are the valid forms, and `rate(1 hours)` is
refused as real EventBridge refuses it. A minute is the finest schedule AWS runs, and there is no
unit below it.

`cron(<six fields>)` names absolute instants in UTC. The six fields are minutes, hours,
day-of-month, month, day-of-week and year, making the every-day-at-noon expression `cron(0 12 * * ?
*)`. A five-field expression, the form Unix cron takes, is refused naming the six-field form.
Day-of-week runs `1-7` or `SUN-SAT` with Sunday as one, unlike Unix cron. The day-of-month and
day-of-week fields cannot both say something, and whichever one is standing aside is written `?`.

A scheduled rule only works on the `default` bus, as it does on real AWS, and a `ScheduleExpression`
on any other bus is refused.

`DisableRule` stops a scheduled rule firing while it is off, and `EnableRule` picks up from the next
due instant. What was missed while it was off stays missed. `DeleteRule` stops it for good, and
`PutRule` replacing a scheduled rule restarts the schedule from the replacement.

A rule with no target still fires, and what it produced can be read with `eventsOn(...)`. That is
useful for asserting on the schedule itself before there is anything to deliver to.

## Deploying from a CloudFormation template

`AWS::Events::EventBus`, `AWS::Events::EventBusPolicy` and `AWS::Events::Rule` deploy through
[simulated CloudFormation](https://yulinsim.dev/services/cloudformation/). A stack that declares its routing in a template can
be exercised end to end. A rule carries its `EventPattern` or `ScheduleExpression`, its `State`, and
its inline `Targets`, and a target ARN resolved by `Fn::GetAtt` from a function or queue in the same
template works as it would in a real deployment.

```typescript sim-event-bridge-cloudformation
/**
 * A rule and its target, deployed from a template rather than by the SDK.
 */

import { PutEventsCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const handled: unknown[] = [];

await simAws.lambda().createFunction({
  input: {
    FunctionName: "fulfilment",
    Role: "arn:aws:iam::888888888888:role/FulfilmentRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: unknown) => {
        handled.push(event);
        return { ok: true };
      }),
    },
  },
});

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      OrdersRule: {
        Type: "AWS::Events::Rule",
        Properties: {
          Name: "orders",
          // A template carries the pattern as an object, where the API takes
          // it as a string of JSON.
          EventPattern: { source: ["orders.service"] },
          Targets: [
            {
              Id: "fulfilment",
              Arn: "arn:aws:lambda:us-east-1:888888888888:function:fulfilment",
            },
          ],
        },
      },
      // The grant CDK emits alongside a Lambda target, and that the target
      // needs here too.
      PermissionForEventsToInvokeLambda: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          FunctionName: "fulfilment",
          Action: "lambda:InvokeFunction",
          Principal: "events.amazonaws.com",
          SourceArn: { "Fn::GetAtt": ["OrdersRule", "Arn"] },
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: JSON.stringify({ orderId: "order-1" }),
      },
    ],
  }),
);

await simAws.backgroundTasksComplete();

console.log(handled.length); // 1
```

`Ref` returns the **name** of a bus or a rule, and never its ARN. That is what AWS returns, and it
makes a bus `Ref` usable straight away as another resource's `EventBusName`. The ARN comes from
`Fn::GetAtt ... Arn`, which an `AWS::Lambda::Permission` `SourceArn` needs. An unnamed rule gets a
name generated from the stack name, the logical ID and a tail derived from both, as
[the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
describe. A rule name caps at 64 characters. A stack name and logical ID longer than that together
are trimmed to 25 characters each, and either takes what the other leaves.

A target in an unsimulated service is left out of the rule, and the rule's
other targets still work. A property with no simulated behaviour, such as `HttpParameters` on a
target or `KmsKeyIdentifier` on a bus, is left out in the same way. Each one is recorded in the
Resource's `ignoredProperties`. Tearing the stack down removes the buses, policies, rules and targets
it created.

A rule or bus declaring `Tags` is created with them, so the tags a CDK app puts on every resource
with `Tags.of(app).add(...)` reach its rules and buses.

## Receiving events from a SaaS partner

A SaaS partner such as Stripe sends events to an account through a partner event source, named like
`aws.partner/stripe.com/ed_...`. The partner creates the source from its own account, so a test
shares one with `addPartnerEventSource(...)`. The account then creates a partner event bus with the
same `Name` and `EventSourceName`, and `putPartnerEvents(...)` sends events onto it as the partner
would.

```typescript sim-event-bridge-partner-events
/**
 * Receiving Stripe's events on a partner event bus.
 */

import {
  CreateEventBusCommand,
  PutPartnerEventsCommand,
  PutRuleCommand,
} from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const events = simAws.eventBridge();
const source = "aws.partner/stripe.com/ed_test_billing";

// What Stripe does when an event destination is set up for the account.
events.addPartnerEventSource(source);

// What the account does to receive from it.
await events.createEventBus(
  new CreateEventBusCommand({ Name: source, EventSourceName: source }),
);
await events.putRule(
  new PutRuleCommand({
    Name: "subscriptions",
    EventBusName: source,
    EventPattern: JSON.stringify({
      source: [{ prefix: "aws.partner/stripe.com" }],
      "detail-type": ["customer.subscription.created"],
    }),
  }),
);

// What Stripe sends when a subscription starts.
await events.putPartnerEvents(
  new PutPartnerEventsCommand({
    Entries: [
      {
        Source: source,
        DetailType: "customer.subscription.created",
        Detail: JSON.stringify({
          id: "evt_test_subscription",
          type: "customer.subscription.created",
          data: { object: { id: "sub_test" } },
        }),
      },
    ],
  }),
);

console.log(events.receiptsOn(source)[0]?.matchedRuleNames); // ["subscriptions"]
```

`putPartnerEvents(...)` takes the entries of the partner's `PutPartnerEvents` request. Each entry's
`Source` names a shared source, and the event goes to the bus of the same name. Rules match it on
`source`, `detail-type` and `detail` like any other event. A target receives the usual envelope, with
`account` set to the receiving account. Stripe puts its event type in `DetailType` and the whole
Stripe event object, as JSON, in `Detail`. An entry whose `Source` names no shared source fails the
whole request with `ResourceNotFoundException`.

An `AWS::Events::EventBus` with `Name` and `EventSourceName` both set to the source name creates the
same bus from a template, and a rule names it with a `Ref` to the bus.

The source has to be shared before the bus is created. `CreateEventBus` fails with
`ResourceNotFoundException` when it is missing, and a template creating the bus fails its stack, as
both do on AWS. A `Name` that differs from the `EventSourceName` is a `ValidationException`, as is a
`/` in the name of a bus created without one.

`DescribeEventSource` reports the source as `PENDING` until its bus exists, and `ACTIVE` after.
Deleting the bus puts it back to `PENDING`. An event sent while the source is pending is dropped,
as AWS documents.

Only the partner sends events to a partner event bus. `PutEvents` naming one is refused with a
`ValidationException` (its `EventBusName` takes no `/`).

## Reading back a failed delivery

Real EventBridge tells the caller nothing about a failed delivery. A `PutEvents` that matched a rule
whose target refuses the call still answers with an event id. `deliveryFailures` explains a target
that is unexpectedly empty:

```typescript sim-event-bridge-delivery-failures
/**
 * Finding out why a target received nothing.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import { CreateQueueCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

// A queue with no policy admitting EventBridge.
await simAws.sqs().createQueue(new CreateQueueCommand({ QueueName: "orders" }));

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);
await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [{ Id: "q", Arn: "arn:aws:sqs:us-east-1:888888888888:orders" }],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      { Source: "orders.service", DetailType: "OrderPlaced", Detail: "{}" },
    ],
  }),
);
await simAws.backgroundTasksComplete();

const [failure] = simAws.eventBridge().deliveryFailures;

console.log(failure?.targetId); // "q"
console.log(failure?.message);
// "The queue policy of arn:aws:sqs:... does not allow events.amazonaws.com..."
```

A target that names nothing reads differently from one whose policy said no, because a policy saying
no is a modelled outcome a test may be asking for on purpose.

`JSON.stringify` on a failure carries the message alongside the rule, the target and the event it
names.

## Retrying and dead-lettering a delivery

A target can carry a `RetryPolicy` and a `DeadLetterConfig`, from `PutTargets` or from a target in an
`AWS::Events::Rule`. The dead-letter queue receives an event once EventBridge gives up delivering it.

```typescript sim-event-bridge-dead-letter
/**
 * Sending an event a target refused to its dead-letter queue.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const dlqArn = "arn:aws:sqs:us-east-1:888888888888:undelivered-orders";

// A dead-letter queue admitting EventBridge for the rule.
const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "undelivered-orders" }));
await simAws.sqs().setQueueAttributes(
  new SetQueueAttributesCommand({
    QueueUrl,
    Attributes: {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "events.amazonaws.com" },
            Action: "sqs:SendMessage",
            Resource: dlqArn,
            Condition: {
              ArnEquals: {
                "aws:SourceArn":
                  "arn:aws:events:us-east-1:888888888888:rule/orders",
              },
            },
          },
        ],
      }),
    },
  }),
);

// A target queue that was never created, so every delivery fails.
await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);
await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [
      {
        Id: "fulfilment",
        Arn: "arn:aws:sqs:us-east-1:888888888888:fulfilment",
        RetryPolicy: { MaximumRetryAttempts: 2 },
        DeadLetterConfig: { Arn: dlqArn },
      },
    ],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      { Source: "orders.service", DetailType: "OrderPlaced", Detail: "{}" },
    ],
  }),
);
await simAws.backgroundTasksComplete();

const { Messages } = await simAws
  .sqs()
  .receiveMessage(
    new ReceiveMessageCommand({ QueueUrl, MessageAttributeNames: ["All"] }),
  );

console.log(Messages?.[0]?.MessageAttributes?.["ERROR_CODE"]?.StringValue);
// "NO_RESOURCE"
```

The message body is the event, as JSON. Its attributes are the ones EventBridge documents.
`RULE_ARN` and `TARGET_ARN` name where the event was going. `ERROR_CODE` and `ERROR_MESSAGE` say why
it failed, and `RETRY_ATTEMPTS` counts the retries made. `EXHAUSTED_RETRY_CONDITION` is
`MaximumRetryAttempts` or `MaximumEventAgeInSeconds` when a retry limit ran out.

`ERROR_CODE` is `NO_PERMISSIONS` for a target that refused EventBridge and `NO_RESOURCE` for one
that is not there. Every other failure is `ERROR_FROM_TARGET`. EventBridge lists these codes
without saying which failure gets which.

A missing target and a refusal are never retried, because the same request gets the same answer.
EventBridge sends both straight to the dead-letter queue, and so does Yulin. Any other failure is
retried on the simulation's clock. The first retry is due one second after the failed attempt, and
each following wait doubles to 2, 4, 8 seconds and so on. Retries stop at `MaximumRetryAttempts`, or
once the event is `MaximumEventAgeInSeconds` old. A retry only runs as `advanceBy(...)` moves the
clock past it.

EventBridge sends to the dead-letter queue as `events.amazonaws.com`, with the rule ARN as
`aws:SourceArn`, so the queue policy has to admit it. A dead-letter queue that is missing or refuses
EventBridge leaves the failure in `deliveryFailures`. An event that reached its dead-letter queue
leaves nothing there.

A Lambda target is invoked asynchronously. Once Lambda accepts the invocation the delivery is done,
and a handler error is left to the function's own retries and destinations.

## Permissions

Most operations are authorized by simulated IAM against the bus ARN. The two that name no bus
authorize against `*` instead, and a policy naming a bus will not allow either. Those are
`events:ListEventBuses`, which has no bus-level resource on real AWS, and `events:TestEventPattern`,
which reaches no bus at all.

```typescript sim-event-bridge-iam-policy
/**
 * A policy allowing events onto one bus and nothing else.
 */

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Action: "events:PutEvents",
      Resource: "arn:aws:events:us-east-1:888888888888:event-bus/orders",
    },
  ],
};

console.log(JSON.stringify(policy).length > 0); // true
```

A caller refused by IAM gets `AccessDeniedException`. Permission is checked before the bus is looked
up, and a caller who may not reach a bus is refused whether or not that bus exists.

A target's `RoleArn` is the Role the rule reaches it as. Adding the target hands EventBridge that
Role, and `PutTargets` authorizes `iam:PassRole` against it. See
[passing a Role to a service](https://yulinsim.dev/services/iam/#passing-a-role-to-a-service) in the IAM docs.

## Tagging rules and buses

`PutRule` and `CreateEventBus` take `Tags`, and `TagResource`, `UntagResource` and
`ListTagsForResource` change and read them afterwards. Each names the rule or bus by its ARN, and an
ARN naming neither is `ResourceNotFoundException`. The `default` bus can be tagged too.

A `PutRule` replacing an existing rule keeps the tags that rule holds and ignores any it carries, as
the PutRule reference says. Tags on an existing rule change through `TagResource` and
`UntagResource`.

A tag key runs from 1 to 128 characters and a value to 256. A key under the reserved `aws:` prefix
is refused as `ValidationException`. A rule or bus holds at most 50 tags. The API reference
documents no error of its own for a request over that, so it is refused as `ValidationException`
too. A refused request leaves the tags as they were.

A request on a rule or bus carries its tags to IAM as `aws:ResourceTag/<key>`. `PutRule`,
`CreateEventBus` and `TagResource` carry the tags they set as `aws:RequestTag/<key>` and their keys
as `aws:TagKeys`, and `UntagResource` carries the keys it removes as `aws:TagKeys`. Creating a rule
or bus with tags needs `events:TagResource` as well.

```typescript sim-event-bridge-tags
/**
 * Tagging an event bus and deciding PutEvents on its tags.
 */

import {
  CreateEventBusCommand,
  ListTagsForResourceCommand,
  PutEventsCommand,
  TagResourceCommand,
} from "@aws-sdk/client-eventbridge";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "123456789012" });

const created = await simAws.eventBridge().createEventBus(
  new CreateEventBusCommand({
    Name: "orders",
    Tags: [{ Key: "team", Value: "orders" }],
  }),
);

await simAws.eventBridge().tagResource(
  new TagResourceCommand({
    ResourceARN: created.EventBusArn,
    Tags: [{ Key: "stage", Value: "test" }],
  }),
);

const listed = await simAws
  .eventBridge()
  .listTagsForResource(
    new ListTagsForResourceCommand({ ResourceARN: created.EventBusArn }),
  );

console.log(listed.Tags);
// [ { Key: 'team', Value: 'orders' }, { Key: 'stage', Value: 'test' } ]

await simAws.iam().createRole({
  input: {
    RoleName: "OrdersPublisher",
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
    RoleName: "OrdersPublisher",
    PolicyName: "PublishToOwnTeam",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "events:PutEvents",
        Resource: "*",
        Condition: { StringEquals: { "aws:ResourceTag/team": "orders" } },
      },
    }),
  },
});

const put = await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        EventBusName: "orders",
        Source: "orders.service",
        DetailType: "OrderPlaced",
        Detail: "{}",
      },
    ],
  }),
  {
    caller: {
      kind: "arn",
      arn: "arn:aws:iam::123456789012:role/OrdersPublisher",
    },
  },
);

console.log(put.FailedEntryCount); // 0
```

## Scoping

Buses belong to one account and region, as they do on real AWS:

```typescript sim-event-bridge-scoping
/**
 * Event buses in two Regions of the same Account.
 */

import { CreateEventBusCommand } from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws
  .account("111111111111")
  .region("eu-west-2")
  .eventBridge()
  .createEventBus(new CreateEventBusCommand({ Name: "orders" }));

const elsewhere = simAws.account("111111111111").region("us-east-1");

console.log(elsewhere.eventBridge().findEventBus("orders")); // undefined
```

A `PutEvents` entry and a rule's target can both name a bus ARN in another account or region. See
[sending events to another bus](#sending-events-to-another-bus). Every other operation takes a bus of
its own account and region.

## Supported operations

- `CreateEventBus`, `DeleteEventBus`, `DescribeEventBus`, `ListEventBuses` and `PutEvents`.
- `PutPermission` and `RemovePermission`, with the bus policy deciding on a caller from another
  account.
- Partner event buses created with `EventSourceName`, and `DescribeEventSource`. A test acts as the
  partner through `addPartnerEventSource(...)` and `putPartnerEvents(...)`.
- `PutRule`, `DeleteRule`, `DescribeRule`, `ListRules`, `EnableRule`, `DisableRule` and
  `TestEventPattern`.
- `TagResource`, `UntagResource` and `ListTagsForResource` on rules and buses, with tags reaching
  IAM as `aws:ResourceTag/<key>`.
- Scheduled rules, with a `rate(...)` or six-field `cron(...)` `ScheduleExpression`, fired by
  advancing the simulation's clock.
- Event pattern matching on exact values, nested fields, lists, `prefix`, `suffix`,
  `equals-ignore-case`, `anything-but`, `wildcard`, `cidr`, `numeric`, `exists` and `$or`.
- `PutTargets`, `RemoveTargets`, `ListTargetsByRule` and `ListRuleNamesByTarget`, with delivery to a
  simulated Lambda function, SQS queue, SNS topic, Step Functions state machine, Kinesis stream,
  Firehose stream, log group or event bus.
- A target's `RoleArn`, assumed for each delivery, or the target's own resource policy where it has
  none.
- A target's `Input`, `InputPath`, `InputTransformer`, `SqsParameters` and `KinesisParameters`.
- ECS targets, running a simulated task through the target's `RoleArn` with the task definition and
  `TaskCount` from `EcsParameters` and container overrides from the target's `Input`.
- Targets in another account or region of the same simulation, admitted by the target's own resource
  policy on `aws:SourceArn` or `aws:SourceAccount`, as real EventBridge does.
- `deliveryFailures` for a delivery that failed.
- A target's `RetryPolicy`, retried on the simulation's clock, and its `DeadLetterConfig`, with the
  dead-letter message attributes EventBridge documents.
- The `default` bus in every account and region, without one being created.
- A `CloudWatch Alarm State Change` event on the default bus for every state change of a
  [simulated CloudWatch alarm](../cloudwatch/README.md).
- Bus descriptions, creation timestamps from the simulation's clock, and prefix-narrowed paged
  listings.
- The event envelope EventBridge builds from an entry, reached through `eventsOn(...)`.
- IAM authorization against the bus ARN.
- `iam:PassRole` authorization of the `RoleArn` a target carries.
- SDK interception of `EventBridgeClient`.

## Limitations

- A target ARN naming a service missing from [the target table](#sending-matched-events-to-targets)
  is refused by `PutTargets`. These include API destinations, Batch, CodeBuild, CodePipeline,
  Redshift, SageMaker, Systems Manager and AppSync. A template's target is left out and recorded.
- `Input`, `InputPath` and `InputTransformer` are refused on an event bus target. AWS takes none of
  them for a bus in another account.
- An `InputPath` missing from the event sends `null`. AWS leaves the behaviour undocumented.
- CloudWatch Logs resource policies are absent. A log group admits every rule, where real
  CloudWatch Logs needs a policy naming EventBridge.
- A log event is stamped with the time it was written. The `timestamp` a log group's template builds
  is ignored.
- A target with no `RetryPolicy` is delivered once. Real EventBridge retries such a target for up to
  24 hours and 185 times. Retry waits are deterministic powers of two seconds, where real
  EventBridge uses exponential backoff with jitter. The fixed sequence lets a test move the clock to
  a known retry.
- An ECS target's `EcsParameters` takes `TaskDefinitionArn` and `TaskCount`, and takes and ignores
  `LaunchType`, `PlatformVersion`, `NetworkConfiguration` and `CapacityProviderStrategy`, since
  there is no placement and no network here for them to apply to. Anything else it can carry, such
  as `Group`, `Tags` or `PropagateTags`, is refused outright.
- An ECS target's `Input` is read as the task's overrides, and a `containerOverrides` list is how a
  rule sets a container's environment. A target with no `Input` runs the task with no overrides, and
  the matched event never reaches the container.
- A `TaskCount` above one runs that many simulated tasks, and a bound container handler runs once
  for each of them, in this process and one after another.
- Numbers are compared after JSON parsing, so `300`, `300.0` and `3.0e2` are one value here. Real
  EventBridge compares the JSON token when matching an exact value, and so may tell those forms
  apart. Use `numeric` to compare numbers. That is what it is for.
- The complexity of `wildcard` conditions is unchecked. Real EventBridge refuses a pattern whose
  `wildcard` conditions are too complex together.
- A rule needs an `EventPattern`, a `ScheduleExpression` or both. Real EventBridge takes a rule with
  neither, which matches nothing and fires never. Here that rule is refused.
- A scheduled rule only fires while a test advances the simulation's clock. Nothing runs on the
  host's clock, and a simulation left alone in real time fires nothing.
- `ScheduleExpressionTimezone` and the `L`, `W` and `#` cron wildcards are refused. Everything is
  read in UTC.
- Firing is exact and exactly once. Real EventBridge may deliver a scheduled event a few seconds
  late, and may deliver it more than once.
- EventBridge Scheduler is a separate service, simulated separately. See
  [simulated Scheduler](https://yulinsim.dev/services/scheduler/).
- A rule `RoleArn` (left out and recorded in a template), managed rules and the `ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS` state are
  all refused at `PutRule`.
- `AWS::Events::Archive`, `AWS::Events::Connection`, `AWS::Events::ApiDestination` and
  `AWS::Events::Endpoint` are absent as CloudFormation resource types.
- `PutRule` and `PutTargets` take a bus of their own account and region. Real EventBridge lets a bus
  policy admit another account to manage rules on the bus.
- Event bus encryption with a customer managed key, dead letter queues, logging configuration and
  global endpoints are refused. A template's bus is created without them, and each is recorded.
- The buses here are the ones AWS now calls classic custom event buses. The newer custom event bus,
  with its subscribers and event retention, is not simulated.
- A pending partner event source never expires, and `DescribeEventSource` leaves out
  `ExpirationTime`. Its `CreatedBy` is the segment after `aws.partner/`, such as `stripe.com`.
  `ListEventSources`, `ActivateEventSource` and `DeactivateEventSource` are absent, as are the
  partner's own commands. A partner is a test calling `addPartnerEventSource(...)` and
  `putPartnerEvents(...)`.
- Archives, replay, schema registry and discovery, API destinations and connections are not
  simulated.
