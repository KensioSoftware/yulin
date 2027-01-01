# Simulated SQS

Yulin simulates Amazon SQS standard and FIFO queues for tests and local development. You can create
queues, send and receive messages, test visibility timeouts and redrive messages to dead-letter
queues. Messages are stored in memory, time-based behavior uses the simulation's clock, and simulated
IAM authorizes every operation.

Import SQS-specific types from `@kensio/yulin/sqs`.

## Creating a queue and sending a message

```typescript sim-sqs-send-and-receive
/**
 * Sending a message to a simulated queue and receiving it.
 */

import {
  CreateQueueCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl }),
);
const message = received.Messages?.[0];

console.log(message?.Body); // "order-1"

await sqs.deleteMessage(
  new DeleteMessageCommand({
    QueueUrl,
    ReceiptHandle: message?.ReceiptHandle,
  }),
);
```

A queue URL is `https://sqs.<region>.amazonaws.com/<account-id>/<name>`, and the ARN is
`arn:aws:sqs:<region>:<account-id>:<name>`. An SQS ARN has no resource type in it. The queue name
follows the account id directly.

`CreateQueue` is idempotent, as it is on real AWS. A second request for the same name returns the
existing queue's URL when the attributes it names match, and fails with `QueueNameExists` when they
differ. A request naming no attributes always matches.

## Visibility timeouts

A received message is hidden from other consumers for the queue's visibility timeout, which is 30
seconds by default. If the consumer does not delete it, the message becomes available again when the
simulated clock reaches the end of that timeout.

```typescript sim-sqs-visibility-timeout
/**
 * A message that was received but never deleted, coming back once its
 * visibility timeout lapses.
 */

import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: { VisibilityTimeout: "30" },
  }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);

const first = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(first.Messages?.length); // 1

// The message is invisible to everyone else while the timeout runs.
const empty = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(empty.Messages); // undefined

await simAws.clock().advanceBy({ seconds: 31 });

const again = await sqs.receiveMessage(
  new ReceiveMessageCommand({
    QueueUrl,
    MessageSystemAttributeNames: ["ApproximateReceiveCount"],
  }),
);

console.log(again.Messages?.[0]?.Attributes?.["ApproximateReceiveCount"]); // "2"
```

A receive request can override the timeout for the messages it takes with `VisibilityTimeout`, and a
consumer part way through a slow handler can ask for more time with `ChangeMessageVisibility`. The
new timeout runs from the moment of the change rather than from the receive, as it does on real AWS.
A timeout of zero gives the message straight back to the queue.

`ChangeMessageVisibility` on a message whose timeout has already lapsed fails with
`MessageNotInflight`. There is no timeout left to change, and real SQS answers the same way.

See [simulated time](https://yulinsim.dev/time/ "Simulated time docs") for what else the clock can do.

## Receipt handles

Every receive issues a fresh receipt handle, and a delete has to use the handle from the most recent
receive of that message. A handle from an earlier receive is accepted and deletes nothing. Real SQS
accepts one too, and promises only that the message might not be deleted.

This can happen when a consumer runs past the visibility timeout and another consumer receives the
same message. The first consumer's later delete succeeds without deleting the message.

```typescript sim-sqs-stale-receipt-handle
/**
 * A slow consumer deleting with a receipt handle another receive has
 * superseded.
 */

import {
  CreateQueueCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: { VisibilityTimeout: "30" },
  }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);

const slow = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

// The slow consumer takes longer than the visibility timeout, and another
// consumer receives the message in the meantime.
await simAws.clock().advanceBy({ seconds: 31 });
await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

// The delete succeeds and deletes nothing.
await sqs.deleteMessage(
  new DeleteMessageCommand({
    QueueUrl,
    ReceiptHandle: slow.Messages?.[0]?.ReceiptHandle,
  }),
);

await simAws.clock().advanceBy({ seconds: 31 });

const still = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(still.Messages?.[0]?.Body); // "order-1"
```

A handle whose visibility timeout has lapsed with nobody else having received the message since is
still the most recent one, so deleting with it works. A handle the queue never issued fails with
`ReceiptHandleIsInvalid`, and a repeated delete of a message already gone succeeds.

A FIFO queue is stricter, as it is on AWS. `DeleteMessage` and `ChangeMessageVisibility` both refuse
a handle that has been superseded or whose visibility timeout has lapsed, with
`InvalidParameterValue`. On either type of queue, `ChangeMessageVisibility` refuses a message that
has been deleted.

## Dead-letter queues

A `RedrivePolicy` sends repeatedly received messages to a dead-letter queue. After a message reaches
`maxReceiveCount` without being deleted, the next visibility timeout moves it to the queue named by
`deadLetterTargetArn`. Advance the simulated clock to trigger the timeout and move.

```typescript sim-sqs-dead-letter-queue
/**
 * A message a consumer keeps failing on, ending up on the dead-letter queue.
 */

import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

// The dead-letter queue has to exist before anything can point at it.
const { QueueUrl: DeadLetterQueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders-dlq" }),
);

const deadLetter = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({
    QueueUrl: DeadLetterQueueUrl,
    AttributeNames: ["QueueArn"],
  }),
);

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: {
      VisibilityTimeout: "30",
      RedrivePolicy: JSON.stringify({
        deadLetterTargetArn: deadLetter.Attributes?.["QueueArn"],
        maxReceiveCount: 3,
      }),
    },
  }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);

// A consumer takes the message and never gets as far as deleting it.
async function failToHandleMessage(): Promise<void> {
  await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));
  await simAws.clock().advanceBy({ seconds: 31 });
}

await failToHandleMessage();
await failToHandleMessage();
await failToHandleMessage();

// The source queue has given up on it.
const empty = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(empty.Messages); // undefined

const dead = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl: DeadLetterQueueUrl }),
);

console.log(dead.Messages?.[0]?.Body); // "order-1"
```

The message keeps its `MessageId`, body and message attributes, and a test can identify it by any of
them. `ApproximateNumberOfMessages` on both queues reflects the move. A message deleted before its
attempts run out never gets there, and a message still inside its visibility timeout has not moved
yet, because the consumer holding it may still delete it.

`SentTimestamp` is unchanged by the move, as it is on a real standard queue. The dead-letter queue's
`MessageRetentionPeriod` therefore runs from when the message was first sent. That is why AWS
suggests giving a dead-letter queue a longer retention period than the queue feeding it.
`ApproximateReceiveCount` carries on from the source queue, since AWS documents it as counting
receives across all queues. A moved message also reports `DeadLetterQueueSourceArn`, naming the queue
it came from.

The policy is validated when it is set, whether by `CreateQueue` or `SetQueueAttributes`. It has to
be a JSON object with both a `deadLetterTargetArn` and a `maxReceiveCount` between 1 and 1000,
carried as a JSON number or as a string holding one. The `deadLetterTargetArn` has to name a queue
that already exists in the same account and region, as real SQS requires. A policy pointing at
nothing fails there and then, before a message has been lost to it. Anything else fails with
`InvalidParameterValue`.

`GetQueueAttributes` reports `RedrivePolicy` back as the string it was set with.

A dead-letter queue can limit which queues use it with `RedriveAllowPolicy`. A `redrivePermission` of
`denyAll` refuses every queue, and `byQueue` admits the ones listed in `sourceQueueArns` (ten at
most). Setting a `RedrivePolicy` that names a queue whose policy excludes the source fails with
`InvalidParameterValue`.

### Draining a dead-letter queue

`StartMessageMoveTask` moves the messages on a dead-letter queue back to the queues they came from,
or to one queue named by `DestinationArn`. The move runs in the background. Call
`simAws.backgroundTasksComplete()` to wait for it.

```typescript sim-sqs-message-move-task
/**
 * Redriving a dead-letter queue once the consumer has been fixed.
 */

import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ListDeadLetterSourceQueuesCommand,
  ListMessageMoveTasksCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl: DeadLetterQueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders-dlq" }),
);
const deadLetter = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({
    QueueUrl: DeadLetterQueueUrl,
    AttributeNames: ["QueueArn"],
  }),
);
const SourceArn = deadLetter.Attributes?.["QueueArn"];

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: {
      RedrivePolicy: JSON.stringify({
        deadLetterTargetArn: SourceArn,
        maxReceiveCount: 1,
      }),
    },
  }),
);

const sources = await sqs.listDeadLetterSourceQueues(
  new ListDeadLetterSourceQueuesCommand({ QueueUrl: DeadLetterQueueUrl }),
);

console.log(sources.queueUrls?.length); // 1

// The message is received once, never deleted, and given up on.
await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);
await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));
await simAws.clock().advanceBy({ seconds: 31 });

await sqs.startMessageMoveTask(new StartMessageMoveTaskCommand({ SourceArn }));
await simAws.backgroundTasksComplete();

const tasks = await sqs.listMessageMoveTasks(
  new ListMessageMoveTasksCommand({ SourceArn }),
);

console.log(tasks.Results?.[0]?.Status); // "COMPLETED"
console.log(tasks.Results?.[0]?.ApproximateNumberOfMessagesMoved); // 1

const back = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(back.Messages?.[0]?.Body); // "order-1"
```

A redriven message is a new one. It has a new `MessageId` and `SentTimestamp`, and its receive count
starts again.

A task given `MaxNumberOfMessagesPerSecond` moves that many messages at once, then as many again for
each second the simulated clock advances. `CancelMessageMoveTask` stops it part way and leaves the
moved messages where they went. `ListMessageMoveTasks` reports the latest task, or up to ten with
`MaxResults`, and gives a `TaskHandle` only for one that is still running.

The source has to be another queue's dead-letter queue. The destination has to be a different queue
of the same type (standard or FIFO). One task runs on a queue at a time. A task that meets a message
it cannot place ends as `FAILED` with a `FailureReason`. In a task with no
`DestinationArn`, a message sent straight to the dead-letter queue is one, because it has no source
queue to go back to. Deleting the destination queue fails the task too. Deleting the dead-letter queue
stops the task, and `ListMessageMoveTasks` then answers `ResourceNotFoundException`.

The caller needs `sqs:StartMessageMoveTask`, `sqs:ReceiveMessage`, `sqs:DeleteMessage` and
`sqs:GetQueueAttributes` on the dead-letter queue, and `sqs:SendMessage` on every queue the messages
go to.

## CloudWatch metrics

A queue publishes its metrics to [simulated CloudWatch](../cloudwatch/README.md) under `AWS/SQS`,
dimensioned by `QueueName`. An alarm on a dead-letter queue fires when a message lands there:

```typescript sim-sqs-dead-letter-alarm
/**
 * An alarm firing on a message that reached the dead-letter queue.
 */

import {
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

await simAws.clock().setTo(new Date("2026-08-30T09:00:00Z"));
await sqs.createQueue(new CreateQueueCommand({ QueueName: "orders-dlq" }));

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: {
      RedrivePolicy: JSON.stringify({
        deadLetterTargetArn: `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders-dlq`,
        maxReceiveCount: 1,
      }),
    },
  }),
);

await simAws.cloudWatch().putMetricAlarm(
  new PutMetricAlarmCommand({
    AlarmName: "OrdersDeadLettered",
    Namespace: "AWS/SQS",
    MetricName: "ApproximateNumberOfMessagesVisible",
    Dimensions: [{ Name: "QueueName", Value: "orders-dlq" }],
    Statistic: "Maximum",
    Period: 60,
    EvaluationPeriods: 1,
    Threshold: 0,
    ComparisonOperator: "GreaterThanThreshold",
  }),
);

// A consumer takes the message and never deletes it.
await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);
await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));
await simAws.clock().advanceBy({ minutes: 2 });

const { MetricAlarms } = await simAws
  .cloudWatch()
  .describeAlarms(
    new DescribeAlarmsCommand({ AlarmNames: ["OrdersDeadLettered"] }),
  );

// ALARM.
console.log(MetricAlarms?.[0]?.StateValue);
```

Three of the metrics are levels, with one value for each minute of simulated time:

| Metric                                  | Unit    | Reported for                                     |
| --------------------------------------- | ------- | ------------------------------------------------ |
| `ApproximateNumberOfMessagesVisible`    | Count   | Every minute the queue is active, zeros included |
| `ApproximateNumberOfMessagesNotVisible` | Count   | Minutes with a message in flight                 |
| `ApproximateAgeOfOldestMessage`         | Seconds | Minutes with a message to age                    |

The value is what the queue held as the minute ended, and its timestamp is the start of that minute.
The minute still running has no value yet.

A queue is active while it holds a message, and for six hours after its last message or request. An
idle queue holding a message goes on reporting it until the retention period drops it. After six
hours empty and untouched the levels stop, and an alarm on one goes to `INSUFFICIENT_DATA` unless
`TreatMissingData` says otherwise.

On a dead-letter queue `ApproximateAgeOfOldestMessage` counts from when the message was moved there. A
standard queue leaves a message received three or more times out of the age.

The other three are counts, stamped with the time of the request:

- `NumberOfMessagesSent` counts messages added by `SendMessage` and `SendMessageBatch`. A move to a
  dead-letter queue is left out, and so is a duplicate dropped by a FIFO queue.
- `NumberOfMessagesReceived` counts the messages each receive returned.
- `NumberOfMessagesDeleted` counts accepted deletes. Deleting the same message twice counts twice.

## Delays

`DelaySeconds` hides a new message until it lapses, either set on the queue for every message or on
one message as it is sent.

```typescript sim-sqs-delayed-message
/**
 * A message that cannot be received until the delay it was sent with lapses.
 */

import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.sendMessage(
  new SendMessageCommand({
    QueueUrl,
    MessageBody: "order-1",
    DelaySeconds: 60,
  }),
);

const early = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(early.Messages); // undefined

await simAws.clock().advanceBy({ seconds: 61 });

const late = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(late.Messages?.[0]?.Body); // "order-1"
```

`MessageRetentionPeriod` works on the same clock. A message on the queue for longer than the
retention period (four days by default) is gone.

## Message attributes

Message attributes round-trip, and both digests are computed. `MD5OfMessageBody` is an MD5 of the
body, and `MD5OfMessageAttributes` uses the length-prefixed encoding real SQS digests attributes
with. A consumer checking either against its own digest is checking a real MD5.

A receive returns no attributes unless it names them, as on real AWS. `All` or `.*` selects every
attribute, a bare name selects one, and a name ending in `.*` selects a prefix.

```typescript sim-sqs-message-attributes
/**
 * Message attributes on a simulated queue, and asking for them back.
 */

import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

const sent = await sqs.sendMessage(
  new SendMessageCommand({
    QueueUrl,
    MessageBody: "order-1",
    MessageAttributes: {
      tenant: { DataType: "String", StringValue: "acme" },
      attempt: { DataType: "Number", StringValue: "1" },
    },
  }),
);

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl, MessageAttributeNames: ["All"] }),
);
const message = received.Messages?.[0];

console.log(message?.MessageAttributes?.["tenant"]?.StringValue); // "acme"
console.log(message?.MD5OfMessageAttributes === sent.MD5OfMessageAttributes); // true
console.log(message?.MD5OfBody === sent.MD5OfMessageBody); // true
```

The name and data type rules are the real ones. A data type is `String`, `Number` or `Binary`, and
each takes a custom label after a dot, so `Number.int` is a number as far as the rules go. A
reserved `AWS.` or `Amazon.` prefix on a name, a data type built on none of the three, or a value
that disagrees with its data type is refused. A test finds any of those without going near AWS.

The message system attributes are asked for separately, with `MessageSystemAttributeNames`, or with
the discontinued `AttributeNames` that means the same thing. `SentTimestamp`,
`ApproximateReceiveCount`, `ApproximateFirstReceiveTimestamp` and `SenderId` are reported.

`SenderId` is the unique id of the identity that sent the message. That is a User's `UserId`, a
Role's `RoleId` joined to the session name with a colon, or the account id for an account root. It
matches the `UserId` that `sts:GetCallerIdentity` gives the same caller.

## Queue attributes

`GetQueueAttributes` returns only the attributes a request names, as real SQS does, and `All` names
every attribute this simulation holds. The defaults are the AWS ones. `VisibilityTimeout` is 30,
`DelaySeconds` 0, `MessageRetentionPeriod` 345600, `MaximumMessageSize` 1048576 and
`ReceiveMessageWaitTimeSeconds` 0.

```typescript sim-sqs-queue-attributes
/**
 * Reading the counts and settings of a simulated queue.
 */

import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.setQueueAttributes(
  new SetQueueAttributesCommand({
    QueueUrl,
    Attributes: { VisibilityTimeout: "120" },
  }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);
await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-2" }),
);
await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

const read = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["All"] }),
);

console.log(read.Attributes?.["VisibilityTimeout"]); // "120"
console.log(read.Attributes?.["ApproximateNumberOfMessages"]); // "1"
console.log(read.Attributes?.["ApproximateNumberOfMessagesNotVisible"]); // "1"
console.log(read.Attributes?.["QueueArn"]); // "arn:aws:sqs:us-east-1:888888888888:orders"
```

The other settable attributes are JSON documents. `RedrivePolicy` and `RedriveAllowPolicy` are covered
under [dead-letter queues](#dead-letter-queues) above and `Policy` under
[queue policies](#queue-policies) below. Each is reported back as the string it was set with.

`MaximumMessageSize` covers the body and the message attributes together. Each attribute counts for
the bytes of its name, its data type and its value.

An attribute real SQS reports and this simulation does not model, `KmsMasterKeyId` for one, is
left out of a response. Real SQS leaves out an attribute a queue has no value for in the same way.
Setting one is refused, because a queue that appeared to accept it would behave differently here than
on AWS.

`PurgeQueue` deletes everything on a queue, hidden messages included.

## Tagging a queue

`CreateQueue` takes `tags`, and `TagQueue`, `UntagQueue` and `ListQueueTags` change and read them
afterwards. A tag is a key and a value, both case-sensitive, held as a map of value by key.
`TagQueue` replaces the value of a key already held. `UntagQueue` passes over a key the queue does
not hold. `ListQueueTags` answers without `Tags` for a queue holding none.

The rules on the SQS quotas page apply. A key runs from 1 to 128 characters and a value to 256
(Unicode letters and digits, whitespace and `_ . : / = + - @`), and neither may begin with the
reserved `aws:` prefix. A request breaking one is `InvalidParameterValue`, and the queue keeps the
tags it had. The page recommends no more than 50 tags on a queue and sets no limit, so none is
enforced.

A request on a queue carries its tags to IAM as `aws:ResourceTag/<key>`. `CreateQueue` and
`TagQueue` carry the tags they set as `aws:RequestTag/<key>` and their keys as `aws:TagKeys`, and
`UntagQueue` carries the keys it removes as `aws:TagKeys`. Creating a queue with tags needs
`sqs:TagQueue` as well as `sqs:CreateQueue`, as the API reference says.

```typescript sim-sqs-tags
/**
 * Tagging a queue and deciding a send on its tags.
 */

import {
  CreateQueueCommand,
  ListQueueTagsCommand,
  SendMessageCommand,
  TagQueueCommand,
} from "@aws-sdk/client-sqs";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "123456789012" });

const created = await simAws.sqs().createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    tags: { team: "orders" },
  }),
);

await simAws.sqs().tagQueue(
  new TagQueueCommand({
    QueueUrl: created.QueueUrl,
    Tags: { stage: "test" },
  }),
);

const listed = await simAws
  .sqs()
  .listQueueTags(new ListQueueTagsCommand({ QueueUrl: created.QueueUrl }));

console.log(listed.Tags); // { team: 'orders', stage: 'test' }

await simAws.iam().createRole({
  input: {
    RoleName: "OrdersSender",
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
    RoleName: "OrdersSender",
    PolicyName: "SendToOwnTeam",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "sqs:SendMessage",
        Resource: "*",
        Condition: { StringEquals: { "aws:ResourceTag/team": "orders" } },
      },
    }),
  },
});

const sent = await simAws
  .sqs()
  .sendMessage(
    new SendMessageCommand({ QueueUrl: created.QueueUrl, MessageBody: "hi" }),
    {
      caller: {
        kind: "arn",
        arn: "arn:aws:iam::123456789012:role/OrdersSender",
      },
    },
  );

console.log(typeof sent.MessageId); // "string"
```

A `CreateQueue` for a queue that already exists answers with its URL and leaves its tags as they
are, whatever tags the request carries.

## IAM permissions

Every operation is authorized against the queue's ARN, which carries the queue name with no resource
type in front of it. Two details of real SQS trip policies up:

- `ListQueues` has no resource type at all. A policy allowing it names `*`. A policy naming one
  queue, or every queue in the Account and Region, grants no listing.
- The batch operations are authorized as their singular action. There is no `sqs:SendMessageBatch`,
  `sqs:DeleteMessageBatch` or `sqs:ChangeMessageVisibilityBatch` action for a policy to name.

The queue's own policy is part of the decision too, covered under [queue policies](#queue-policies)
below. A caller with no permission is refused whether or not the queue exists, since a queue that is
not there has no policy to admit anyone with.

```typescript sim-sqs-iam-policy
/**
 * A Role allowed to consume from one simulated queue and nothing else.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumer",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${accountId}:root` },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrderConsumer",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: ["sqs:ReceiveMessage", "sqs:DeleteMessage"],
        // A queue ARN has no resource type: not "...:queue/orders".
        Resource: `arn:aws:sqs:${regionName}:${accountId}:orders`,
      },
    }),
  }),
);

const caller = { kind: "arn", arn: role.Role.Arn } as const;

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl }),
  { caller },
);

console.log(received.Messages?.[0]?.Body); // "order-1"

try {
  await sqs.sendMessage(
    new SendMessageCommand({ QueueUrl, MessageBody: "order-2" }),
    { caller },
  );
} catch (error) {
  console.log((error as Error).name); // "AccessDenied"
}
```

## Queue policies

A queue's `Policy` attribute is its resource policy, and simulated IAM evaluates it as one. It is
what admits a service principal such as `s3.amazonaws.com`, which owns no identity policies
anywhere. It is also half of what admits a principal from another account, which needs an identity
policy in its own account as well.

The policy is set with `CreateQueue` or `SetQueueAttributes` and read back with
`GetQueueAttributes`.

```typescript sim-sqs-queue-policy
/**
 * A queue policy admitting S3 to send to a queue, for one Bucket only.
 */

import {
  CreateQueueCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.setQueueAttributes(
  new SetQueueAttributesCommand({
    QueueUrl,
    Attributes: {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "s3.amazonaws.com" },
            Action: "sqs:SendMessage",
            Resource: queueArn,
            Condition: { ArnLike: { "aws:SourceArn": "arn:aws:s3:::uploads" } },
          },
        ],
      }),
    },
  }),
);

// S3 has no identity policies anywhere, so the queue policy is the whole
// decision. What it is sending for goes in as aws:SourceArn.
const s3 = { kind: "service", service: "s3.amazonaws.com" } as const;

const sent = await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "uploads/order-1.json" }),
  { caller: s3, sourceArn: "arn:aws:s3:::uploads" },
);

console.log(sent.MessageId !== undefined); // true

// A Bucket the condition does not cover is refused.
try {
  await sqs.sendMessage(
    new SendMessageCommand({ QueueUrl, MessageBody: "reports/order-1.json" }),
    { caller: s3, sourceArn: "arn:aws:s3:::reports" },
  );
} catch (error) {
  console.log((error as Error).name); // "AccessDenied"
}
```

`sourceArn` is what a request says it is being made on behalf of, and `sourceAccount` is the Account
owning that resource, supplied as `aws:SourceAccount`. A request that omits one leaves the key out
entirely, and a statement conditioned on it matches nothing.

A simulated S3 Bucket notifying a queue supplies both. The `ArnLike aws:SourceArn` condition CDK
writes and the `StringEquals aws:SourceAccount` guard AWS documents are each enough on their own.
See [Event notifications](https://yulinsim.dev/services/s3/#event-notifications) on the S3 page for the whole chain.

A caller from another account needs both sides to allow the request, as it does on real AWS. The
queue policy has to name the principal, and that principal's own account has to allow the action.
Either one on its own is a denial.

The policy is validated when it is set, by `CreateQueue` or `SetQueueAttributes`. A malformed
document fails there, before anything has been authorized against it. It has to be a JSON policy
document whose statements each carry an `Effect` of `Allow` or `Deny`, an `Action` or `NotAction`,
and a `Resource` or `NotResource`. Anything else fails with `InvalidAttributeValue`.

`GetQueueAttributes` reports `Policy` back as the string it was set with.

`AddPermission` writes one statement of the policy, allowing the accounts it lists the actions it
lists. `RemovePermission` takes the statement away by its label.

```typescript sim-sqs-add-permission
/**
 * Sharing a queue with another account, and reading the policy that does it.
 */

import {
  AddPermissionCommand,
  CreateQueueCommand,
  GetQueueAttributesCommand,
  RemovePermissionCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.addPermission(
  new AddPermissionCommand({
    QueueUrl,
    Label: "partner",
    AWSAccountIds: ["222222222222"],
    Actions: ["SendMessage"],
  }),
);

const shared = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }),
);

console.log(shared.Attributes?.["Policy"]?.includes("SQS:SendMessage")); // true

await sqs.removePermission(
  new RemovePermissionCommand({ QueueUrl, Label: "partner" }),
);

const unshared = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }),
);

console.log(unshared.Attributes); // undefined
```

A permission can name the actions SQS lets another account use, or `*`. An action that belongs to the
queue's owner (`DeleteQueue` or `SetQueueAttributes`, for example) fails with `InvalidParameterValue`,
and more than seven actions fail with `OverLimit`.

## Batches

`SendMessageBatch`, `DeleteMessageBatch` and `ChangeMessageVisibilityBatch` take up to ten entries. An entry that fails on its own is
reported in `Failed` while the rest of the batch goes through, as real SQS reports it. An empty batch,
more than ten entries, a malformed entry id or two entries sharing an id fail the whole request.

```typescript sim-sqs-send-message-batch
/**
 * A batch send where one entry fails on its own.
 */

import {
  CreateQueueCommand,
  SendMessageBatchCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: { MaximumMessageSize: "1024" },
  }),
);

const sent = await sqs.sendMessageBatch(
  new SendMessageBatchCommand({
    QueueUrl,
    Entries: [
      { Id: "one", MessageBody: "order-1" },
      { Id: "two", MessageBody: "x".repeat(2048) },
    ],
  }),
);

console.log(sent.Successful?.map((entry) => entry.Id)); // ["one"]
console.log(sent.Failed?.[0]?.Code); // "InvalidParameterValue"
```

The messages of one send batch may come to 1 MiB between them, attributes included. A larger batch
fails whole with `BatchRequestTooLong`.

## FIFO queues

A FIFO queue is created with the `FifoQueue` attribute set to `true`, under a name ending `.fifo`.
Each name needs the other. A `.fifo` name without the attribute, or the attribute on any other name,
is refused with `InvalidParameterValue`. A standard queue leaves `FifoQueue` out, and real SQS
answers `FifoQueue: "false"` with `InvalidAttributeName`, as this simulation does too.

Every message sent to a FIFO queue names a `MessageGroupId`. Messages in one group are received in
the order they were sent. A group with a message in flight is held back until that message is
deleted or its visibility timeout lapses. Other groups carry on meanwhile. A receive
returns as many messages from one group as it can before moving on to the next.

```typescript sim-sqs-fifo-queue
/**
 * A FIFO queue holding back a message group while one of its messages is in
 * flight, and deduplicating a retried send.
 */

import {
  CreateQueueCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type SendMessageCommandOutput,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders.fifo",
    Attributes: { FifoQueue: "true", ContentBasedDeduplication: "true" },
  }),
);

const placeOrder = async (
  customer: string,
  order: string,
): Promise<SendMessageCommandOutput> =>
  await sqs.sendMessage(
    new SendMessageCommand({
      QueueUrl,
      MessageBody: order,
      MessageGroupId: customer,
    }),
  );

const first = await placeOrder("customer-1", "order-1");
await placeOrder("customer-1", "order-2");
await placeOrder("customer-2", "order-3");

// A retry inside five minutes is the same message, under the same id.
const retried = await placeOrder("customer-1", "order-1");

console.log(retried.MessageId === first.MessageId); // true

const received = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 1 }),
);

console.log(received.Messages?.[0]?.Body); // "order-1"

// While order-1 is in flight, customer-1's next order waits behind it.
const meanwhile = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10 }),
);

console.log(meanwhile.Messages?.map((message) => message.Body)); // ["order-3"]

await sqs.deleteMessage(
  new DeleteMessageCommand({
    QueueUrl,
    ReceiptHandle: received.Messages?.[0]?.ReceiptHandle,
  }),
);

const next = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(next.Messages?.[0]?.Body); // "order-2"
```

A send with no `MessageGroupId` fails with `MissingParameter`. A per-message `DelaySeconds` is
refused with `InvalidParameterValue` (a FIFO queue takes a delay at queue level only).

A FIFO queue drops a message whose deduplication id it accepted in the last five minutes. The send
still succeeds, and answers with the original message's `MessageId` and `SequenceNumber`. The id is
the `MessageDeduplicationId` the sender gives, or the SHA-256 of the body when the queue has
`ContentBasedDeduplication` set to `true`. A send carrying no id to a queue without content-based deduplication fails with
`InvalidParameterValue`.
The five minutes run on the simulation's clock, and a deleted message's id is still remembered for
the rest of them. `DeduplicationScope` set to `messageGroup` makes an id unique within its message
group, where the default `queue` makes it unique across the whole queue.

Each message gets a `SequenceNumber`, reported by the send and as a system attribute on receive.
It is a twenty-digit number that grows with every message. The numbers are spaced apart, as real
ones are, and a test should only compare them.

A receive asking for system attributes gets `MessageGroupId`, `MessageDeduplicationId` and
`SequenceNumber` on a FIFO message.

`ReceiveRequestAttemptId` repeats a FIFO receive. Retried within five minutes, it returns the same
messages under the same receipt handles and restarts their visibility timeout. Once any of them has
been deleted or had its visibility changed, the retry is an ordinary receive.

A FIFO queue refuses to delete a message with a receipt handle whose visibility timeout has lapsed.
The request fails with `InvalidParameterValue`, and the message stays on the queue. A standard queue
accepts the same request and leaves the message where it is.

A FIFO queue's dead-letter queue has to be a FIFO queue, and a standard queue's has to be a standard
queue. A moved message keeps its group and its sequence number, and its deduplication id becomes its
message id, as real SQS replaces it. Its retention period starts again on the dead-letter queue, as
real SQS restarts it for a FIFO queue.

`FifoThroughputLimit` takes `perQueue` or `perMessageGroupId`, and `perMessageGroupId` needs
`DeduplicationScope` set to `messageGroup`. The setting is held and validated, and this simulation
throttles no request. Setting `ContentBasedDeduplication`, `DeduplicationScope` or `FifoThroughputLimit` on a
standard queue fails with `InvalidAttributeName`.

A standard queue takes a `MessageGroupId` too, as real SQS fair queues do. The group is reported
back on receive. Delivery order stays the same. A `MessageDeduplicationId` on a standard queue
is refused with `InvalidParameterValue`.

## Deleting a queue

`DeleteQueue` removes the queue and everything on it. Real SQS holds a deleted queue's name for 60
seconds, and so does this. Advancing simulated time past the hold frees the name. A stack redeployed
in the same test depends on that.

```typescript sim-sqs-delete-queue
/**
 * A deleted queue holding its name for a minute, as real SQS holds it.
 */

import { CreateQueueCommand, DeleteQueueCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import { SimSqsQueueDeletedRecently } from "@kensio/yulin/sqs";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.deleteQueue(new DeleteQueueCommand({ QueueUrl }));

try {
  await sqs.createQueue(new CreateQueueCommand({ QueueName: "orders" }));
} catch (error) {
  console.log(error instanceof SimSqsQueueDeletedRecently); // true
}

await simAws.clock().advanceBy({ seconds: 61 });

const recreated = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

console.log(recreated.QueueUrl === QueueUrl); // true
```

## Scoping

Queues belong to an account and a region, as they do on real AWS. A queue name is unique within one
account and region and nowhere wider. The same name can name two different queues in two regions.

```typescript sim-sqs-scoping
/**
 * Simulated queues are scoped to an account and region.
 */

import {
  CreateQueueCommand,
  GetQueueUrlCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import { SimSqsQueueDoesNotExist } from "@kensio/yulin/sqs";

const simAws = new SimAws();

const { QueueUrl } = await simAws
  .account("222222222222")
  .region("eu-west-2")
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

try {
  await simAws
    .account("222222222222")
    .region("us-east-1")
    .sqs()
    .getQueueUrl(new GetQueueUrlCommand({ QueueName: "orders" }));
} catch (error) {
  console.log(error instanceof SimSqsQueueDoesNotExist); // true
}

// A queue URL naming another Region reaches nothing either.
try {
  await simAws
    .account("222222222222")
    .region("us-east-1")
    .sqs()
    .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));
} catch (error) {
  console.log(error instanceof SimSqsQueueDoesNotExist); // true
}
```

## Inside a simulated Lambda handler

Function code requiring `@aws-sdk/client-sqs` is routed into the same simulated AWS environment, with
the function's execution role as the caller. A handler consuming a queue therefore has to be allowed
to, by that role's policy, the same as on real AWS.

```typescript sim-sqs-lambda-consumer
/**
 * A simulated Lambda handler consuming a message from a simulated queue.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateQueueCommand, SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const accountId = simAws.defaultAccountId;
const regionName = simAws.defaultRegionName;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

await simAws
  .sqs()
  .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumerRole",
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
    RoleName: "OrderConsumerRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: ["sqs:ReceiveMessage", "sqs:DeleteMessage"],
        Resource: `arn:aws:sqs:${regionName}:${accountId}:orders`,
      },
    }),
  }),
);

const handlerCode = [
  'const { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } = require("@aws-sdk/client-sqs");',
  "exports.handler = async () => {",
  "  const client = new SQSClient({});",
  "  const received = await client.send(new ReceiveMessageCommand({",
  "    QueueUrl: process.env.QUEUE_URL,",
  "  }));",
  "  const message = received.Messages[0];",
  "  await client.send(new DeleteMessageCommand({",
  "    QueueUrl: process.env.QUEUE_URL,",
  "    ReceiptHandle: message.ReceiptHandle,",
  "  }));",
  "  return message.Body;",
  "};",
].join("\n");

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-consumer",
    Role: role.Role.Arn,
    Handler: "index.handler",
    Code: { ZipFile: makeLambdaCodeZip({ "index.js": handlerCode }) },
    Environment: { Variables: { QUEUE_URL: QueueUrl! } },
  }),
);

await simAws.backgroundTasksComplete();

const invoked = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "order-consumer" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "\"order-1\""
```

See [simulated Lambda](https://yulinsim.dev/services/lambda/ "Simulated Lambda docs") for how function code and execution roles
work. `SimSdk` interception works the same way. Intercepting `SQSClient` routes ordinary SDK code
into the simulation with nothing touching the network, covered under
[AWS SDK interception](https://yulinsim.dev/sdk/ "Simulated AWS SDK docs").

## Triggering a Lambda from a queue

A Lambda event source mapping delivers messages from a queue to a function without anything calling
`ReceiveMessage` itself. Messages sent to the queue arrive at the handler as an SQS event, in
batches of up to `BatchSize`.

Delivery runs on the simulation's background scheduler. A test waits for it with
`simAws.backgroundTasksComplete()`.

```typescript sim-sqs-lambda-event-source
/**
 * A message sent to a queue reaching a Lambda through an event source mapping.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";
import {
  makeLambdaZipFileInput,
  type SimLambdaSqsEvent,
} from "@kensio/yulin/lambda";

const simAws = new SimAws();
const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:orders`;

const { QueueUrl } = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "orders" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderConsumerRole",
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

// Lambda polls the queue as the execution role, so the role has to allow it.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrderConsumerRole",
    PolicyName: "ConsumeOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
        Resource: queueArn,
      },
    }),
  }),
);

const consumed: string[] = [];

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "order-consumer",
    Role: role.Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimLambdaSqsEvent) => {
        for (const record of event.Records) {
          consumed.push(record.body);
        }
      }),
    },
  }),
);

await simAws.lambda().createEventSourceMapping(
  new CreateEventSourceMappingCommand({
    EventSourceArn: queueArn,
    FunctionName: "order-consumer",
  }),
);

await simAws
  .sqs()
  .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));

await simAws.backgroundTasksComplete();

console.log(consumed); // ["order-1"]

// The handler returned, so the message has been deleted from the queue.
const remaining = await simAws
  .sqs()
  .receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(remaining.Messages); // undefined
```

A handler that throws leaves the whole batch on the queue instead. The messages stay hidden until
their visibility timeout lapses, come back after that, and eventually move to the dead-letter queue
if the queue has a `RedrivePolicy`. That is the path any other failing consumer takes, and advancing
the clock is what drives it:

```typescript
await simAws.clock().advanceBy({ seconds: 31 });
```

A mapping on a FIFO queue delivers each message group in order. A batch the handler fails holds its
group back until the visibility timeout lapses, and other groups are delivered meanwhile. Real
Lambda caps a FIFO mapping's `BatchSize` at ten and takes no `MaximumBatchingWindowInSeconds` for
one, and so does this simulation.

See [simulated Lambda](https://yulinsim.dev/services/lambda/#triggering-a-function-from-an-sqs-queue "Simulated Lambda event
source mapping docs") for the event shape, partial batch failures, and the
`AWS::Lambda::EventSourceMapping` template resource.

## Deploying a queue from CloudFormation

Simulated CloudFormation creates a queue from an `AWS::SQS::Queue` resource, in the stack's account
and region. The queue is created through `CreateQueue`. A template-created queue gets the same name
validation, the same attribute ranges and the same ARN and URL as one an SDK caller creates.

`Ref` on the resource gives the queue URL rather than its name or ARN, as it does on real AWS, and it
can be handed straight to `SendMessage`. `Fn::GetAtt … Arn`, `Fn::GetAtt … QueueName` and
`Fn::GetAtt … QueueUrl` give those.

```typescript sim-sqs-cloudformation-queue
/**
 * Deploying a queue from a CloudFormation template and sending to it.
 */

import { SendMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      OrdersQueue: {
        Type: "AWS::SQS::Queue",
        Properties: {
          QueueName: "orders",
          VisibilityTimeout: 120,
          MessageRetentionPeriod: 3600,
        },
      },
    },
    Outputs: {
      OrdersQueueUrl: {
        Value: { Ref: "OrdersQueue" },
      },
      OrdersQueueArn: {
        Value: { "Fn::GetAtt": ["OrdersQueue", "Arn"] },
      },
    },
  },
});

await stack.waitForDeployComplete();

// Ref resolves to the queue URL, so it works as a SendMessage QueueUrl.
const queueUrl = stack.output("OrdersQueueUrl");

await simAws
  .sqs()
  .sendMessage(
    new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: "order-1" }),
  );

console.log(stack.output("OrdersQueueArn"));
// "arn:aws:sqs:us-east-1:888888888888:orders"
```

The properties applied to the queue are `VisibilityTimeout`, `DelaySeconds`,
`MessageRetentionPeriod`, `MaximumMessageSize`, `ReceiveMessageWaitTimeSeconds` and
`RedrivePolicy`. Each is passed to `CreateQueue`, and a value outside the range real SQS accepts
fails the resource.

`RedrivePolicy` is the same attribute [dead-letter queues](#dead-letter-queues) covers, and a
template goes through the validation an SDK caller goes through. CloudFormation carries the policy
as an object where SQS carries it as a JSON string, and both spellings arrive at `CreateQueue` the
same way. The `deadLetterTargetArn` has to name a queue that already exists. Naming the dead-letter
queue with `Fn::GetAtt` also puts the two queues in the order they have to be created in.

```typescript
{
  OrdersDlq: {
    Type: "AWS::SQS::Queue",
    Properties: { QueueName: "orders-dlq" },
  },
  OrdersQueue: {
    Type: "AWS::SQS::Queue",
    Properties: {
      QueueName: "orders",
      RedrivePolicy: {
        deadLetterTargetArn: { "Fn::GetAtt": ["OrdersDlq", "Arn"] },
        maxReceiveCount: 3,
      },
    },
  },
}
```

A message the queue gives up on reaches `orders-dlq`, and `GetQueueAttributes` on `orders` reports
the policy back. A policy real SQS would refuse fails the resource, in the words it refuses an SDK
caller with. Terraform's `redrive_policy` and its `aws_sqs_queue_redrive_policy` resource both map
onto this property. A plan carrying either deploys a working dead-letter queue.

A queue with no `QueueName` is named from the stack name, the logical ID and a tail derived from
both. The queue above with its name left out would be `orders-stack-OrdersQueue-` and twelve more
characters, where real CloudFormation ends the name in twelve random ones. The name is trimmed to
the 80 characters a queue name allows, and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how the stack name and the logical ID share what is left.

`FifoQueue: true` deploys a FIFO queue, with `ContentBasedDeduplication`, `DeduplicationScope` and
`FifoThroughputLimit` passed on as queue attributes. A FIFO queue with no `QueueName` gets a
generated name ending `.fifo`, trimmed to leave room for the suffix within 80 characters. A
`QueueName` without the suffix fails the resource, as SQS refuses it. `FifoQueue: false` deploys a
standard queue.

The properties this simulation has no behaviour for are a different case. The queue is created without
them and each one is recorded in
[`stack.ignoredProperties`](https://yulinsim.dev/services/cloudformation/#properties-a-resource-was-created-without).
A stack full of queues still deploys. Those properties are `KmsMasterKeyId`,
`KmsDataKeyReusePeriodSeconds` and `SqsManagedSseEnabled`. `Tags` is simulated, and the queue is
created with them. A property outside the `AWS::SQS::Queue`
schema is recorded the same way.

`KmsDataKeyReusePeriodSeconds` is read for one thing before being recorded. Real SQS takes a period
between 60 seconds and 86,400, and answers anything else with `InvalidAttributeValue`, which fails
the stack at `CreateQueue`. Nothing here encrypts a message either way, and a queue that deployed
with a period outside that range would report a template CloudFormation rejects as working. A period
inside it is recorded like any other skipped property.

`AWS::SQS::QueuePolicy` deploys the policy it names onto each queue in its `Queues` list, through
`SetQueueAttributes`. A policy declared in a template is therefore validated and enforced exactly as
one set through the SDK, and a document SQS would refuse fails the resource. `Queues` carries queue
URLs, and `Ref` on an `AWS::SQS::Queue` gives one.

```typescript
{
  Type: "AWS::SQS::QueuePolicy",
  Properties: {
    Queues: [{ Ref: "OrdersQueue" }],
    PolicyDocument: {
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "s3.amazonaws.com" },
          Action: "sqs:SendMessage",
          Resource: { "Fn::GetAtt": ["OrdersQueue", "Arn"] },
        },
      ],
    },
  },
}
```

CDK works without hand-editing. An `sqs.Queue` with `grantSendMessages(fn)` synthesises a template
that deploys here, with the queue URL reaching the function through its environment and the grant
policy naming the queue by the ARN `Fn::GetAtt` gives. A grant to a service principal synthesises an
`AWS::SQS::QueuePolicy` alongside it, which deploys too.

## Supported operations

Sim SQS currently supports:

- `CreateQueueCommand`, idempotent for a matching name and attributes, and `DeleteQueueCommand`
- `GetQueueUrlCommand` and `ListQueuesCommand`, with a name prefix and paging
- `GetQueueAttributesCommand`, `SetQueueAttributesCommand` and `PurgeQueueCommand`
- `TagQueueCommand`, `UntagQueueCommand` and `ListQueueTagsCommand`, along with `tags` on
  `CreateQueueCommand`
- `SendMessageCommand` and `SendMessageBatchCommand`, with per-message or per-queue delays
- FIFO queues, with ordered message groups, five-minute deduplication by id or by content,
  sequence numbers and `ReceiveRequestAttemptId`
- `ReceiveMessageCommand`, up to ten messages at a time, each under a fresh receipt handle
- `DeleteMessageCommand`, `DeleteMessageBatchCommand`, `ChangeMessageVisibilityCommand` and
  `ChangeMessageVisibilityBatchCommand`
- `AddPermissionCommand` and `RemovePermissionCommand`
- Visibility timeouts, delays and message retention, all on the simulation's clock
- `RedrivePolicy`, moving a message to its dead-letter queue once its receives run out, and
  `RedriveAllowPolicy` on the dead-letter queue
- `StartMessageMoveTaskCommand`, `CancelMessageMoveTaskCommand` and `ListMessageMoveTasksCommand`
- `ListDeadLetterSourceQueuesCommand`, with paging
- `MessageAttributes` round-tripping, with real `MD5OfMessageBody` and `MD5OfMessageAttributes` digests
- The `SentTimestamp`, `ApproximateReceiveCount`, `ApproximateFirstReceiveTimestamp`,
  `DeadLetterQueueSourceArn`, `MessageGroupId`, `MessageDeduplicationId`, `SequenceNumber` and
  `SenderId` system attributes
- `AWS/SQS` metrics in simulated CloudWatch for queue depth, message age, and messages sent, received
  and deleted
- Authorization of every operation by simulated IAM, against the real IAM action and queue ARN
- The `Policy` attribute as the queue's resource policy, admitting another account's principal or a
  service principal, with `aws:SourceArn` and `aws:SourceAccount` conditions honoured
- S3 event notifications sent to a queue, with the event document as the message body
- Calls made from inside a simulated Lambda handler, authorized as the function's execution role
- Lambda event source mappings, delivering messages to a simulated function and deleting the batches
  it handles
- `AWS::SQS::Queue` and `AWS::SQS::QueuePolicy` in a CloudFormation or CDK template, with `Ref`
  giving the queue URL and `Fn::GetAtt` giving `Arn`, `QueueName` and `QueueUrl`, and a
  `RedrivePolicy` on a queue naming its dead-letter queue

## Limitations

Current documented limitations:

- FIFO throughput is unlimited. `FifoThroughputLimit` is validated and held, and every request
  goes through. The 120,000 in-flight message quota is absent too.
- A standard queue refuses `ReceiveRequestAttemptId`, since AWS documents it for FIFO queues only.
  A standard queue's `MessageGroupId` is kept and reported, and fair queueing has no effect on the
  order messages come back in.
- Ordering and duplicates on a standard queue are stricter here than AWS promises. Messages come back oldest first, and a
  message is handed out to one consumer at a time. Real standard queues promise no ordering at all
  and guarantee at-least-once delivery, so a copy of a message can arrive twice there and messages
  can arrive out of order. Redelivery after a visibility timeout lapses is simulated, since that
  follows from the timeout. A duplicate arriving on its own is left out.
- Long polling answers at once. `WaitTimeSeconds` and `ReceiveMessageWaitTimeSeconds` are accepted
  and validated, and a receive returns immediately. The whole simulation runs in the calling process,
  where a wait could only ever time out.
- `DeleteQueue` and `PurgeQueue` take effect immediately, where real SQS may take up to 60 seconds
  over either. The 60-second hold on a deleted queue's name is simulated, so recreating a queue
  straight after deleting it fails with `QueueDeletedRecently` until the clock moves on. A second
  `PurgeQueue` within 60 seconds of the first goes through, where real SQS refuses it with
  `PurgeQueueInProgress`.
- `RedriveAllowPolicy` is checked when a queue's `RedrivePolicy` is set. Tightening it afterwards
  leaves the queues already redriving to it as they are.
- The other `AWS/SQS` metrics are absent. They include `ApproximateNumberOfMessagesDelayed`,
  `NumberOfEmptyReceives`, `SentMessageSize`, and the FIFO and fair queue metrics.
- Metrics are exact and arrive as each minute ends. Real SQS reports approximate values, and takes up
  to 15 minutes to start again for a queue that was inactive.
- `CancelMessageMoveTask` stops a task at once, and the task never reports the `CANCELLING` status. The
  36 hour limit on one task and the limit of 100 running tasks in an account are absent.
- A message move task moves as many messages as could be received when it started. A message in flight
  at that point is not counted. It can still be moved if it becomes visible while the task is running.
- `GetQueueAttributes` reports the `Policy` string that was set. Real SQS re-serialises the document
  and adds an `Id` and a `Sid` to it, so what comes back there differs from what went in.
- A request naming a `QueueOwnerAWSAccountId` other than the scope's own account is refused. A queue
  policy admits another account's principal to a queue here, and leaves that account's own queues
  unreachable from this one.
- Encryption is left out. `KmsMasterKeyId`, `KmsDataKeyReusePeriodSeconds` and
  `SqsManagedSseEnabled` are recorded on an `AWS::SQS::Queue` and applied to nothing, and message
  bodies are held in process memory as they were sent. Anything sharing the process can read them.
  The one thing read off them is the range on `KmsDataKeyReusePeriodSeconds`, so a template real
  SQS refuses does not deploy here.
- `SenderId` is left out of a message a service principal sent, because it has no IAM record to take
  an id from. `AWSTraceHeader` is kept, from a send's `MessageSystemAttributes`
  or, for a message a Lambda function sent, from the invocation that sent it. That is how a
  simulated Lambda function looping through its own queue is stopped. Any other
  `MessageSystemAttributes` entry is refused, and `MD5OfMessageSystemAttributes` is left out.
- A Lambda event source mapping polls one batch at a time. Real Lambda runs several pollers at once
  and scales them with the queue, and what that concurrency does to ordering is invisible here. See
  [simulated Lambda](https://yulinsim.dev/services/lambda/#triggering-a-function-from-an-sqs-queue "Simulated Lambda event
  source mapping docs") for the rest of the mapping limitations.
- `AWS::SQS::Queue` and `AWS::SQS::QueuePolicy` are the SQS resource types CloudFormation creates.
  Any other is reported as unsupported and skipped. A queue attribute outside the range real SQS
  accepts fails the resource, and a property it has no behaviour for is recorded and the queue
  created without it.
- SQS is not served as an HTTP API by `serveSimAws`.
