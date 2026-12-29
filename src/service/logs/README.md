# Simulated CloudWatch Logs implementation

This directory contains the simulated CloudWatch Logs service implementation. Log groups, log
streams, the events in them, and how long they are kept.

An event expires on simulated time, once it is older than its group's retention. `SimLogsEventExpiry`
holds a group's retention beside the clock, and each stream drops what has expired as it is read. A
change of retention drops the expired events first. A log group with no retention keeps its events
forever, which is the AWS default.

`SimLogsAcceptedEvents` applies the same clock to a write. It turns away events too new, too old or
already expired, and reports where each run of them ends.

## Entry points

- `sim-logs.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public CloudWatch Logs simulator API for `@kensio/yulin/logs`.

A `SimLogs` instance owns a `SimLogsLogGroupStore` holding its log groups. The simulator is scoped
to an account and region because real log groups are: a group name is unique within one account and
region, and its ARN names the region.

## Log group model

Group state lives under `group/`.

`SimLogsLogGroup` is the stored resource: its name, its two ARNs, when it was made, its retention,
and the streams inside it. The group owns its streams rather than a service-wide stream table
owning them, because a stream has no identity outside the group it belongs to: two groups may hold
streams of the same name, and deleting a group takes its streams with it.

`sim-logs-arn.ts` builds every ARN this service reports or authorizes against. There are two forms
of a log group ARN and both matter. `simLogsLogGroupArn` names the group alone, which is what
`DescribeLogGroups` reports as `logGroupArn`. `simLogsLogGroupWildcardArn` appends `:*`, which is
what it reports as `arn` and, more importantly, what IAM policies are written against: granting
`logs:PutLogEvents` on a group means granting it on the streams inside, and the wildcard is what
covers them. A policy leaving it off reaches nothing, here and on real AWS.

The separator before the name is a colon rather than a slash, so a Lambda log group gives an ARN
with two colons in a row. That is how real CloudWatch Logs writes it, and it is why `parseSimArn`
is no use for these.

`SimLogsRetention` holds the fixed set of retention periods real CloudWatch Logs accepts. It is a
set rather than a range, which is the part that surprises people: `RetentionInDays: 10` looks
reasonable and is refused.

## Stream and event model

Stream state lives under `stream/`, and what a stream holds lives under `event/`.

`SimLogsLogStream` keeps its events in the order they arrived and reads them back oldest first.
Real CloudWatch Logs only requires a single batch to be in ascending timestamp order, so a later
batch may carry older events than one already accepted, and reading is where the two are put back
together. `compareSimLogsEvents` breaks a tie on the event ID, which increases with ingestion, so
two events sharing a millisecond come back in the order they were written rather than in whatever
order the streams happened to be walked.

`SimLogsEventIds` belongs to the service rather than to a stream, so an event ID is unique across
the whole simulated service the way the real one is unique across an account. The format is a
zero-padded counter rather than the long opaque number AWS generates: sortable and unique is
everything a caller can rely on about the real one.

`SimLogsEventBatch` is where a batch is checked. The chronological rule is the one worth having,
because the obvious way to build a batch is to collect lines from several places and send them in
whatever order they were collected, and an account refuses exactly that. The size limit counts the
26 bytes per event that AWS counts, so a batch refused here is a batch that would be refused there.

`sim-logs-event-window.ts` narrows events to a time range. The range is half open: `startTime` is
included and `endTime` is not. That asymmetry is easy to get wrong from either side, which is why
it lives in one place both readers share.

## Filter patterns

`SimLogsFilterPattern` picks one of three compilers from the character a pattern opens with. They
live under `event/pattern/`. `SimLogsTextPattern` reads plain text terms, `SimLogsJsonPattern` reads
`{ $.level = "ERROR" }`, and `SimLogsDelimitedPattern` reads `[level, ..., size > 1000]`.

The two structured compilers share `SimLogsPatternReader`. It holds the tokens and reads conditions
joined by `&&` and `||`. A compiler supplies the condition itself, which is a selector and a
comparison in one and a field name and a comparison in the other.

A match answers with the values the pattern read. `TestMetricFilter` reports them, a metric filter
publishes from them, and a subscription delivery carries the space-delimited ones as
`extractedFields`.

A pattern that cannot be read raises `InvalidParameterException`. Matching everything in its place
would leave a test passing for a reason unrelated to what it asserts.

Four behaviours are inferred, because the AWS documentation leaves them open:

- The last field of a space-delimited pattern takes the rest of a longer line. The documented
  `[w1=ERROR, w2]` matches lines of seven words, and the CloudWatch Logs blueprint for OpenSearch
  reads a whole JSON document out of the last field of `[timestamp, request_id, event]`.
- `!=` on a selector that points at nothing does not match.
- A boolean is compared with `IS` only. The guide calls a value node a string or a number.
- An ordering operator reads a JSON number, and does not read a string holding one.

## Commands

Command handling lives under `command/`, grouped by what it acts on rather than by operation, so
that the commands sharing a store and a set of rules sit together.

`SimLogsAuthorizer` is the only thing that reaches IAM. An operation on a named group authorizes
against that group's wildcard ARN; `DescribeLogGroups` names no particular group, so it authorizes
against `log-group:*` in the account and region, which is the resource it actually reaches. A
policy scoped to one group therefore fails to describe them all, as it would in an account.

`SimLogsPage` is shared by the listings that page on an offset. The two reads of log events have
pages of their own, because events expire from the front of a stream while a caller is still paging
through it. Their tokens name an event (`sim-logs-event-token.ts`). `SimLogsSearchPage` is the
`FilterLogEvents` one, and its token carries the sort order too. `SimLogsEventCursor` pages
`GetLogEvents` in both directions and answers with two tokens. Reaching either end gives the same
token back, and a caller polling a stream keeps it and asks again.

`refuseUnsimulatedLogGroupInput` refuses `kmsKeyId` and a non-standard log group class rather than
dropping them, following the same rule as the rest of the simulator: something accepted and
ignored here would be applied in an account.

## CloudFormation

`cfn/` creates `AWS::Logs::LogGroup` and the three delivery Resource types from a template,
following the shape every other service's resource factory has. `SimCfnLogGroupProperties` reads the two properties this simulation acts on
and `SimCfnLogGroupPropertyRules` records the rest, so a reader can tell a real property this
simulation chose not to act on from one CloudWatch Logs has never had.

Creation goes through `CreateLogGroup`, and the refusal it answers a name already in use with is
caught. The group under that name is adopted. A declared group and one a Lambda function made for
itself are the same thing here, where real CloudFormation fails a deploy that declares a group
already in the account. A function that logged during test setup has already created
`/aws/lambda/orders`, and failing over it would be noise.

Going through the command is what authorizes the deployment's caller for `logs:CreateLogGroup`. The
refusal for a taken name is raised after that decision. A deployment denied the action fails
whether or not the group is there. `RetentionInDays` goes through `PutRetentionPolicy` for the same
reason, and a Resource setting no retention asks for nothing (a real deploy of that template asks
for nothing either).

Registering the service had one consequence worth recording. `SimCdkProviderScaffolding` used to
recognise a CDK provider function's log group and report it as deliberately left out, because
nothing simulated log groups and reporting it as a gap would have read as a missing feature. Now
that log groups are created, that branch is gone: a Resource type a service creates is created, and
an empty log group is exactly what an account is left with when nothing invokes the provider
function either.

## Subscription filters

`subscription/` delivers what is written to a log group onward to a Lambda function, a Kinesis stream
or a Firehose stream. `SimAwsLogsSubscriptionDestinations` reads the destination ARN and hands the
delivery to `lambda/` or `stream/`.

The shape follows simulated SNS's fan-out, for the same reasons. `SimLogsSubscriptionFanOut`
schedules a delivery on the background scheduler rather than making it inline, because real
CloudWatch Logs answers `PutLogEvents` before anything is delivered and a destination that throws
must not fail the write that triggered it. `SimAwsLogsSubscriptionFunctions` resolves the function
when an event is delivered rather than when it is built: simulated Lambda records its output here,
so reaching it during construction would be a cycle with no bottom.

Each filter gets only the events its own pattern matched, in one delivery, so a handler receives the
lines it subscribed to rather than everything that happened to be written. The payload is gzipped
and base64 encoded under `awslogs.data` exactly as AWS encodes it, because the first thing a real
subscription handler does is gunzip that field; delivering the document in the clear would be easier
to read in a test and would break every handler written against a real subscription.

Two checks matter and happen in different places. The destination is checked at
`PutSubscriptionFilter`, as real CloudWatch Logs checks it, so a function that never granted
permission fails the call rather than leaving a filter that drops every event in silence. The
resource policy is then consulted again on every delivery, so a permission taken away afterwards
stops delivery, which is what an account does.

A destination ARN may carry a version or alias qualifier. `SimLogsSubscriptionFunctionArn` holds it
beside the function name and `permittedSimLogsDestinationFunction` resolves it through
`getSimFunctionTarget` at both of those points. The alias is what the delivery is authorized
against, and the version behind it is what runs.

A stream destination is reached through a role. `assumeSimLogsSubscriptionRole` assumes it with the
log group as the `aws:SourceArn`, and `permittedSimLogsStreamCaller` evaluates the write permission
at the same two points. The check writes nothing. Real CloudWatch Logs sends a control message, and
a test reading the stream would find a record its own log events did not produce.

Failures are kept rather than thrown. Real CloudWatch Logs tells nobody about a failed delivery,
which would leave a test with a handler that mysteriously never ran, so every failure lands in
`subscriptionFailures` for a test to read.

## Delivery

`delivery/` holds the three resources that carry another service's logs somewhere. CloudFront
standard logging v2 is what they were built for here. A distribution has no logging property of its
own, and a template that turns logging on is these three resources and nothing else.

Each of the three has its own store, because their identities differ. A source and a destination are
named by the caller, and a delivery is named by an identifier `SimLogsDeliveryIds` issues. In two of
the three the key that matters most is a second one. A source is unique by the resource it covers,
and that is what refuses a second delivery source over one distribution. A delivery is unique by the
source and destination pair it joins.

`requiredSimLogsDeliveredService` reads the service off the resource ARN, as CloudWatch Logs does,
and `requireSimLogsDeliveryRegion` is where the CloudFront region rule lives. That one rule is the
only one modelled. CloudFront is the one service whose delivery is pinned to a region other than its
own resource's.

The output format rule lives in `SimLogsDeliveryDestinationStore`. It compares two puts, and a
destination on its own holds only the one value. A put that would change the format is refused, and
a caller changing a format has to delete the destination and make it again. In a template that is a
replacement, which sim CloudFormation already does to any Resource whose entry changed.

The errors here are `ValidationException` and `ConflictException`. The delivery operations were
added to CloudWatch Logs long after the log group operations and carry the error shape AWS gives
newer APIs. The two halves of one service therefore report a bad input under different names, and a
caller catching by name has to know which half it is talking to.

The CloudFormation creators go through the ordinary commands, as the log group creator does. None of
them adopts what is already there, because there is no equivalent of a log group a function made for
itself. A template therefore hits the same refusals an SDK caller would, down to the region rule and
the one source per distribution.

`SimLogsDeliveryOperations` and `SimLogsDeliveryInspection` hold the facade's nine delivery methods
and its delivery accessors. `SimLogs` grows by one delegating method per simulated operation and was
already at the length this codebase allows.

## Writing from the rest of the simulation

`SimLogsServiceWriter`, under `write/`, is how a simulated service records its own output. It is
deliberately not the command layer: nothing validates a batch, pages, or authorizes, because real
CloudWatch Logs does not put a Lambda function's own output through `PutLogEvents` either.

Nothing on that path fails. A group or stream that is not there is made rather than refused, so
deleting a log group mid-test does not take the next invocation down with it, which is what real
Lambda does when its group has gone.

Authorization is the deliberate divergence. A real function needs `logs:CreateLogGroup` and
`logs:PutLogEvents` on its execution Role, and one without them produces no logs at all, in silence.
Simulating that faithfully would mean nearly every function in a test logged nothing with no failure
to explain why, so writing is unconditional here.

Only zip-packaged Lambda code reaches this. A handler function reference runs in the host scope with
no streams of its own, so there is nothing to tee without patching a global the whole test run
shares.

## What is not simulated

Logs Insights queries, export tasks, encryption and data protection
policies are all absent. Log groups hold tags, through the shared `SimAwsResourceTags`, and
`simLogsTagConditionIam` gives a group's tags to a request naming the group or a stream in it.
Nothing else here holds tags. A stream's `storedBytes` is always zero too, which matches
real CloudWatch Logs: it stopped reporting the figure per stream in 2019.

Metric filters are here, in `metric/`, and publish into the simulated CloudWatch of the log
group's own Account and Region. A `metricValue` naming a field the matched event has no number in
publishes nothing, and `metricPublicationFailures` says so. Real CloudWatch Logs disables a filter
that generates too many dimension values, and nothing here counts them.

No log file is ever delivered. A delivery records that a source was joined to a destination and how
the records would be written, which is what a test of a construct that sets logging up has to assert
on. Writing CloudFront access log files into the bucket is a separate piece of work.

Subscription filters refuse a logical destination, which is how CloudWatch Logs reaches another
Account, and an OpenTelemetry endpoint.
