# Simulated SQS implementation

This directory contains the simulated SQS service implementation, for standard and FIFO queues.

The guiding decision here is that visibility is a timestamp rather than a timer. A received message
records the instant it is hidden until, and it becomes receivable again when the simulation's clock
reaches that instant. Nothing has to fire, so a test advances simulated time instead of waiting out a
real thirty seconds, and the behaviour a consumer slower than its visibility timeout actually hits is
testable in a millisecond.

## Entry points

- `sim-sqs.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public SQS simulator API for `@kensio/yulin/sqs`.

A `SimSqs` instance owns a `SimSqsQueueStore` holding its queues. The simulator is scoped to an
account and region because real queues are: both the queue URL and the ARN name the region, and a
queue name is unique within one account and region rather than globally.

## Queue model

Queue state lives under `queue/`.

`SimSqsQueue` is the stored resource: its name, its ARN and URL, its attributes, its timestamps and
its messages. The queue owns its messages rather than a service-wide message table owning them,
because everything a message does depends on the queue's attributes: how long it stays hidden once
received, how long it is kept, and how large it is allowed to be.

`SimSqsQueueArn` builds both the ARN and the URL, since they carry the same three facts in two
formats. A queue ARN has no resource type separator, so it is `arn:aws:sqs:region:account:name`
rather than anything with a `queue/` in it. That is also why `parseSimArn` returns undefined for one,
and why `SimSqsQueueUrl` does the URL parsing this service needs. The URL format itself is
`sqsQueueUrl`, which anything holding a queue ARN builds through rather than writing the format out
again: an event source mapping polling a queue and a simulated service notifying one both mean the
same URL. `sqsQueueUrlOf` and `sqsQueueArnOf` are the two directions of that conversion for callers
holding only a string, which is how a consumer given a queue URL by a user reaches a queue everything
else names by ARN.

`SimSqsQueueUrl` reads a queue URL into its region, account and name. All three matter: a URL naming
another account or region reaches nothing here rather than having its name read out and looked up
locally.

`SimSqsQueueAttributes` holds the settable attributes as numbers rather than as the strings a request
carries, because that is what the queue's behaviour is expressed in. `SimSqsQueueAttributeNames`
splits reading an attribute from setting one: an attribute real SQS has and this simulation does not
is left out of a response, as real SQS leaves out an attribute a queue has no value for, but setting
one is refused rather than ignored.

The FIFO attributes belong to the queue's type, which `SimSqsQueueName` decides. A name ends `.fifo`
exactly when the queue is FIFO, and `CreateQueue` takes `FifoQueue` out of the request
(`simSqsRequestedQueueType`) before applying the rest. `SimSqsStandardQueueType` and
`SimSqsFifoQueueAttributes` both implement `SimSqsQueueType`. The standard one refuses every FIFO
attribute and reports none. The FIFO one holds `ContentBasedDeduplication`, `DeduplicationScope` and
`FifoThroughputLimit`. Callers read `fifo` off the attributes, and it is undefined for a
standard queue.

`SimSqsRedrivePolicy`, `SimSqsRedriveAllowPolicy` and `SimSqsQueuePolicy` are held apart from the
numeric attributes, because they are JSON documents and because a queue has none of them until one is
set. Each keeps the string it was parsed from, so `GetQueueAttributes` reports back what was set rather than a re-serialised version of
it. `SimSqsQueuePolicy` validates through sim IAM's own `SimIamPolicyDocumentValidator`, so a queue
policy is held to the same rules as any other policy document, and it is held to them when the
attribute is set rather than when the policy is first evaluated.
`SimSqsDeadLetterTargets` resolves the queue a policy names, matching whole ARNs rather than reading
the name out of one: that keeps the account and region in the comparison, which is what makes an ARN
naming another scope find nothing. The target is checked when the policy is set, because a policy
pointing at nothing would look like a working dead-letter queue and lose the messages it was supposed
to keep.

`SimSqsDeletedQueueNames` holds a deleted queue's name for 60 seconds, as real SQS holds it. The hold
is measured on the simulation's clock, so advancing simulated time frees the name. That is the
failure a redeployed stack actually hits.

## FIFO model

Three pieces make a queue FIFO.

`simSqsCheckedOrdering` checks a send against the queue's type. A standard queue keeps a
`MessageGroupId` (real SQS uses it for fair queueing) and refuses a deduplication id. A FIFO queue
requires the group, refuses a per-message delay, and works out the deduplication id, from the
sender or as the SHA-256 of the body. It also returns the deduplication key. That is the id alone, or
the group and the id together when `DeduplicationScope` is `messageGroup`.

`SimSqsQueueIntake` takes the sent message in. On a FIFO queue it looks the key up in a
`SimSqsDeduplicationWindow` and answers a duplicate with the send it duplicates. Otherwise it gives
the message the next number from `SimSqsSequenceNumbers` and adds it. The window holds a key for
five minutes of simulated time whatever happens to the message. `SimSqsMessageWriter` returns the
message it built alongside what the queue accepted. The response takes its digests from the first
and its `MessageId` and `SequenceNumber` from the second, since a duplicate carries the original
message's id and its own body.

`simSqsFifoReceivable` decides what a FIFO queue can hand out. The store holds messages oldest
first, so an in-flight or delayed message is always met before the messages of its group waiting
behind it. That message blocks its group for the rest of the walk. The visible messages left are
grouped by message group and handed out a group at a time. Deleting a FIFO message announces
availability at once, since it can unblock the next message of its group.

`SimSqsReceiveAttempts` holds what each FIFO receive under a `ReceiveRequestAttemptId` took, per
queue, for five minutes. A retry repeats the receive while every message is still on the queue,
under the same receipt handle and hidden until the same instant. It lives with the receive command,
its only caller.

## Polling model

What a simulated consumer of a queue does with one lives under `poll/`. It is here rather than with
any one consumer because two services consume a queue the same way: a Lambda event source mapping and
a long-running ECS container bound to consume one. Writing the loop twice would be two answers to
when a poll happens and what a batch coming back means.

`SimSqsQueuePoller` is that loop. Real consumers poll continuously and nothing in this simulation
runs continuously: an endless loop in a single Node.js process would never yield to the test running
it. So the queue says when there is something to poll for, through `SimSqsQueueActivity`, and a poll
is scheduled in response on the simulation's own clock through `PollSchedule`. A message that is
receivable now schedules a background task; one sent with a delay is scheduled for the instant it
becomes receivable; and a batch that came back is scheduled for the end of its visibility timeout,
so advancing simulated time is what redelivers it. Scheduling a returned batch on the clock even for
a zero visibility timeout is deliberate: a poll that ran straight back round would spin on a batch
the consumer keeps failing.

An announcement only reaches a consumer that was already watching, so a poll that finds nothing asks
the queue when its earliest hidden message comes back and schedules itself for then. That is what
delivers the messages a consumer was created alongside, rather than stranding a queue whose messages
were all in flight when it started.

`SimSqsPollConsumer` is everything the loop needs from whatever is consuming, which is one method: a
`SimSqsPollSession` per poll, or nothing when there is nothing to poll for at the moment. The session
carries the caller each request is made as, the batch size, and what to do with a batch. That is what
differs between the two consumers, and it is asked for per poll rather than held because a consumer
can change either while it is running.

Stopping a poller unwatches the queue and cancels whatever turn was waiting on the clock, through
`BackgroundScheduler.cancelScheduled`. Both halves matter: a poller stopped with a turn still queued
would leave work waiting for a simulation nothing consumes any more.

`SimSqsPollQueues` is the narrow slice of SQS the loop uses, so a consumer depends on what it does
with a queue rather than on the service object. `SimSqsCommandPollQueues` implements it over the
ordinary SQS commands, as the consumer's own role, so simulated IAM authorizes each poll the way real
IAM does. `SimSqsUnreachablePollQueues` is what a service built outside a SimAws instance gets: it
refuses and leaves the wording to the consuming service, since only that service can say how to give
itself a queue.

## Message model

Message state lives under `message/`.

`SimSqsMessage` is what is on the queue: its id, its body, its attributes and when it was sent.
`SimSqsMessageVisibility` is the part that changes as it is handed out and given back, and it is the
reason the two are separate: a delay and a visibility timeout are the same idea seen from either side
of a first receive, so both are one instant the message is invisible until.

`SimSqsMessageBody` validates the size and characters real SQS validates, and holds a real MD5 of the
body. The digest is real because that is the whole point of it: a sender comparing `MD5OfMessageBody`
against its own digest either finds the body it sent or finds a bug.

`SimSqsMessageAttributes` is the set of attributes on one message, with the length-prefixed digest
encoding real SQS uses for `MD5OfMessageAttributes`. It is a set rather than a list of separate values
because both the digest and a receive request's selection are properties of the set.
`SimSqsMessageAttributePayload` splits a text value from a binary one, so nothing downstream has to
ask which kind it is holding.

`SimSqsMessageStore` holds a queue's messages and every receipt handle it has issued. Handles live
here rather than on the messages because a handle outlives the message it names: real SQS accepts a
delete for a message already deleted and refuses a handle it never issued, and only a store of what
has been issued can tell those two apart.

Retention is applied whenever the messages are looked at rather than scheduled, so advancing
simulated time past `MessageRetentionPeriod` loses the messages AWS would have dropped instead of
keeping them indefinitely. Moving a message to a dead-letter queue works the same way, in
`SimSqsQueue.applyLifecycle`: a message that has used up its receives moves the next time its
visibility lapses, and nothing has to fire for that to happen.

The one thing redrive needs that retention does not is that a queue other than the one being asked
about can change. So `SimSqsQueueStore.applyLifecycle` brings every queue in the scope up to date,
and `SimSqsQueueAccess` runs it before answering from any of them. A test reading only the dead-letter
queue would otherwise find it empty, because the source queue is what notices the move.

`SimSqsQueueActivity` is how a consumer that cannot poll continuously keeps up with a queue. Real SQS
is polled continuously by whatever consumes it, and nothing in this simulation runs continuously, so
a simulated consumer that would poll is told instead.

The queue announces every transition it makes: a message arriving (`add`, which covers a move to a
dead-letter queue as well as a send), a message being handed out and hidden (`recordHandle`), and a
message having its visibility changed (`hideMessage`). Each carries the instant the message becomes
receivable rather than now, because a delayed or in-flight message is not receivable yet. Without the
last two, a message another consumer took would come back to the queue with nothing watching for it.

An announcement only reaches whoever was watching at the time, so `nextAvailability` answers the
other half: when the earliest message a queue cannot hand out yet becomes receivable. A consumer that
started watching a queue whose messages were all in flight asks that rather than waiting for an
announcement that has already been made. A Lambda event source mapping is the one thing using either
(see [the Lambda service README](../lambda/README.md)).

## Metrics

`SimSqsMetrics` publishes a queue's `AWS/SQS` metrics through simulated CloudWatch's service writer.
The counts are published by the commands that send, receive and delete.

The levels are read on demand. A real queue is sampled every minute, and a task per queue per minute
would be ten thousand tasks for a test advancing its clock by a week. Between requests a queue's depth
depends only on its messages and the time, so `SimSqsQueueHistory` works out the minutes that have
passed just before anything changes. Minutes with the same depth are held as one run.
`SimSqsQueueGauge` turns the runs into samples when CloudWatch reads the metric.

Two rules keep that history right. `catchUp` has to run before the messages change, which `add` and
`applyLifecycle` see to. A message also has to move to its dead-letter queue at the instant its
visibility lapsed, however late anything looks. `SimSqsQueueStore.applyLifecycle` makes the moves of
every queue in time order for that reason.

## Message move tasks

`redrive/` holds the tasks that drain a dead-letter queue. `SimSqsMessageMoveTask` schedules its first
run in the background, and with a rate it schedules another on the simulation's clock a second later
while there are messages left. `SimSqsMessageMoveDestinations` picks the queue for each message and
authorizes `sqs:SendMessage` on it as the caller that started the task. It asks once before the task
starts, and again for every message. `SimSqsMessageMoveTasks` holds the tasks by queue object, and a
queue recreated under the same name therefore starts with none.

## Command handling

AWS SDK-style operations are implemented under `command/`, grouped by the collaborators they share
rather than one class per command, so the `SimSqs` facade stays a delegation:

- `command/queue/` — `CreateQueue`, `GetQueueUrl`, `ListQueues`, `DeleteQueue`, the attribute
  commands, `PurgeQueue` and the permission commands
- `command/message/` — the send, receive, delete and visibility commands
- `command/redrive/` — `ListDeadLetterSourceQueues` and the message move task commands
- `command/authorize/` — the shared IAM authorizer
- `command/sim-sqs-command.types.ts` — the command types gathered for the facade

`SimSqsQueueAccess` is how every operation but `ListQueues` reaches its queue: read the queue URL,
find the queue that URL implies, authorize the action against it, then require it to be there.
Finding the queue comes before authorizing because the queue's own policy is part of the decision.
A caller with no permission is still refused for a queue that does not exist rather than told the
queue is missing, because a queue that is not there contributes no policy and cannot admit anyone.

`SimSqsMessageWriter` is shared by `SendMessage` and every entry of `SendMessageBatch`, so the two
cannot drift apart on what a delay means or how large a body may be. `SimSqsReceiveRequest` is the
same idea for receiving: the whole request is checked before the first message is touched, so an
invalid request never half-receives one.

`sim-sqs-batch-entries.ts` holds the two halves of batch behaviour real SQS distinguishes. An empty
batch, too many entries, a malformed id or two entries sharing one take the whole request down;
anything else is one entry's own failure, reported in `Failed` while the rest of the batch goes
through.

As elsewhere, implementation code under `src/` does not import real AWS SDK packages. The structural
command types in `*.command.ts` match the SDK shapes closely enough for callers to pass real SDK
command instances.

## CloudFormation

`cfn/` holds the `AWS::SQS::Queue` and `AWS::SQS::QueuePolicy` resource factories.
`SimCfnSqsQueueProperties` reads the template properties into the shape `CreateQueue` takes, and
`SimCfnSqsQueueCreator` sends that command, so a queue a template deployed is the same thing an SDK
caller would have got. Nothing about the attribute ranges or the name rules is repeated here.

`SimCfnSqsQueuePolicyCreator` goes through `SetQueueAttributes` for the same reason, so a policy
declared in a template is validated and enforced exactly as one set through the SDK. A queue policy
has no existence of its own in SQS: it is the `Policy` attribute of the queues it names, so the
resource's simulated object is the first queue it named. `Ref` on an `AWS::SQS::Queue` gives its URL,
which is what `Queues` carries and what `SetQueueAttributes` takes.

A property this simulation has no behaviour for is recorded against the Resource and the queue is
created without it. `KmsDataKeyReusePeriodSeconds` is read on the way past all the same.
`validateSimCfnSqsKmsDataKeyReusePeriod` holds it to the minute-to-a-day range real SQS accepts, and
hangs off the property in `unsimulatedPropertyReasons` through the shared
`SimCfnSkippedProperties` seam rather than off a call site of its own. Nothing here encrypts a
message either way, and a period outside that range fails the stack at `CreateQueue` on real AWS.
See the CloudFormation service README for what the seam is for.

`FifoQueue: true` becomes the `FifoQueue` attribute, and the FIFO properties pass through as
attributes of the same names. `FifoQueue: false` is left out of the request, since real SQS takes
the attribute as `true` only. Any other value fails the resource. The failure is worded as
an invalid resource. Sim CloudFormation skips a resource whose error reads as unsupported, and
skipping is the wrong answer for a queue that cannot be created as asked.

`SimCfnSqsQueueName` generates the name for a queue the template does not name, from the stack name
and the logical ID, ending it `.fifo` for a FIFO queue. It applies the 80 characters a queue name allows through the shared
`SimCfnGeneratedResourceName`, which ends the name in a tail derived from the other two parts, in
place of the random characters real CloudFormation ends one with.

`Ref` and `Fn::GetAtt` behaviour lives with the other CloudFormation value adapters, in
`cloudformation/resource/cfn/sqs/`. `Ref` gives the queue URL, as real CloudFormation does.

## Authorization

`SimSqsAuthorizer` authorizes each operation against the queue's ARN, which carries the queue name
with no resource type in front of it. A policy written with a `queue/` in the resource matches nothing
here, as it matches nothing on real AWS.

Two details are real SQS behaviour worth keeping:

- `ListQueues` authorizes against `*`, because real SQS gives it no resource type at all. A policy
  naming one queue ARN, or every queue ARN in the Account and Region, therefore allows no listing.
- The batch operations authorize as their singular action. Real SQS has no `sqs:SendMessageBatch`,
  `sqs:DeleteMessageBatch` or `sqs:ChangeMessageVisibilityBatch` action, so a policy naming one grants
  nothing.

The queue's `Policy` attribute goes into the decision as its resource policy, through
`simSqsQueueResourcePolicies`. That is what admits a caller with no identity policy of its own: a
principal from another Account, or a service principal such as `s3.amazonaws.com`, which owns no
identity policies anywhere. A queue with no policy contributes nothing and the decision is left to
the caller's identity policies, as it is on real AWS.

`SimSqsRequestOptions` carries a `sourceArn` and a `sourceAccount` alongside the caller, supplied to
IAM as `aws:SourceArn` and `aws:SourceAccount`. A simulated service reaching a queue on a resource's
behalf sets both, which is how a queue policy granting a service principal tells one Bucket from
another, and one Account's Buckets from another's. A request that does not carry one leaves the key
out rather than supplying an empty string, so a statement conditioned on it fails to match.

`SimSqsServiceSendAuthorizer` answers whether a service principal may send to a queue, as a decision
rather than a thrown error. A service asks it before it has a message to send: simulated S3
validates a notification destination when the configuration naming it is applied, and has to report
the refusal as part of refusing the configuration. Sending later goes through `SendMessage` as
usual, which authorizes the same way, so nothing is remembered from the earlier question.

A request naming another Account as the queue owner is still refused rather than quietly answered
with a local queue of the same name: a queue policy admits another Account's principal to a queue
here, it does not make another Account's queues reachable through this one.

## Divergences worth knowing

- Ordering and duplicates are stricter than AWS promises: messages come back oldest first, and a
  message is handed out to one consumer at a time. Real standard queues make no ordering promise and
  deliver at least once. Redelivery once a visibility timeout lapses is simulated, since that follows
  from the timeout; a duplicate arriving on its own is not.
- `ReceiveMessageWaitTimeSeconds` and `WaitTimeSeconds` are accepted and not waited out. Nothing else
  is running that could send a message during the wait, so waiting could only ever time out.
- `DeleteQueue` and `PurgeQueue` happen at once, where real SQS may take up to a minute over either.
  The 60 second hold on a deleted queue's name is simulated.
- FIFO throughput is unlimited, and `FifoThroughputLimit` is held and validated only. `ReceiveRequestAttemptId`
  is refused on a standard queue.
- The encryption attributes are refused when a request sets them, and recorded against the Resource
  when a CloudFormation template declares them.
- `GetQueueAttributes` reports the `Policy` string that was set. Real SQS re-serialises the document
  and adds an `Id` and a `Sid`, so what comes back there is not byte for byte what went in.
- `RedriveAllowPolicy` is checked when a `RedrivePolicy` is set, and never again for that queue.
- A Lambda event source mapping polls one batch at a time, where real Lambda runs several pollers and
  scales them with the queue.
- An S3 event notification arrives as one ordinary message with no message attributes. The
  `s3:TestEvent` real S3 puts on a queue when a configuration naming it is applied is not sent; see
  the S3 service README for why.

The full list is in [docs/services/sqs](../../../docs/services/sqs/).
