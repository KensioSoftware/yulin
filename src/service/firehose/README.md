# Simulated Kinesis Data Firehose implementation

This directory holds the simulated Kinesis Data Firehose service. S3 is the only destination.

A delivery stream is a source, a destination and a buffer. Records arrive from where the source says
they do, wait until the buffer passes one of its two bounds, and leave as one S3 Object. A
`DirectPut` delivery stream takes them from `PutRecord`. A `KinesisStreamAsSource` one reads them off
a simulated Kinesis stream.

## Entry points

- `sim-firehose.ts` is the in-memory service object for one Account and Region scope.
- `index.ts` exports the public API for `@kensio/yulin/firehose`.

A `SimFirehose` owns a `SimFirehoseDeliveryStreamStore` holding its delivery streams, and three
`SimFirehoseFailures` lists holding the buffers it could not write, the batches it could not transform
and the source streams it stopped reading. The simulator is scoped to an Account and Region because real delivery streams are. A
delivery stream ARN names the Region, and a delivery stream name is unique within one Account and
Region.

This one is built with collaborators, unlike most of the self-contained services. It takes the
simulated S3 of its own scope as a `SimFirehoseObjectDestination`, and the simulated Kinesis of that
scope as a `SimFirehoseRecordSource`. Each interface names the operations one half of the delivery
stream needs, and `SimS3` and `SimKinesis` implement them structurally. A `SimFirehose` built with no
Kinesis falls back to `SimFirehoseNoRecordSource`, which refuses every read and says how to reach a
stream.

Its third collaborator is `SimFirehoseFunctions`, the simulated Lambda of the same scope. A
transformation is an `Invoke` through it.

The failure lists are the same `SimFirehoseFailures` under `failure/`, each holding one subclass of
`SimFirehoseFailure`. A refusal is recorded quietly and
anything else is warned about once, which is the line `SimS3NotificationFailures` draws for the same
reason. Taking `s3:PutObject` or `kinesis:GetRecords` off a Role is what a test checking the refusal
does.

## Delivery stream model

Delivery stream state lives under `stream/`, and what it delivers to under `destination/`.

`SimFirehoseDeliveryStream` is the stored resource. It holds its name, its ARN, its source, its
destination, its version and its tags. `updateDestination` replaces the destination and raises the
version.

`SimFirehoseS3Destination` is a parsed `ExtendedS3DestinationConfiguration`. The Bucket is held by
name as well as by ARN, because a `PutObject` names a Bucket. An S3 Bucket ARN carries no Account
and no Region, and the name is all it has to give.

`SimFirehoseBufferingHints` holds the two bounds in the units the buffer and the scheduler work in,
which are bytes and milliseconds. The bounds Firehose allows are checked when a delivery stream is
created. A request asking for a buffer Firehose would refuse is refused here, at the same call.

`simFirehoseDestinationOf` picks the destination a request declared. A destination outside the
simulation is refused by name, with `SimFirehoseUnsimulatedDestination`. A request carrying both
S3 destinations is refused too, since Firehose takes one destination and the two are one
destination declared twice. A delivery stream created
against Redshift or OpenSearch would take records and drop them, and a test asserting on an empty
Bucket would blame the code under test.

## Source

Where a delivery stream's records come from lives under `source/`, and how it reads them under
`source/read/`.

`simFirehoseSourceOf` reads the source a request declared, the way `simFirehoseDestinationOf` reads
the destination. It answers with a `SimFirehoseDirectPutSource` or a `SimFirehoseKinesisSource`, and
the delivery stream reports its `DeliveryStreamType` from whichever it holds. Both answer
`requirePut`, so a put refuses on the one that reads a stream without a handler asking which kind it
has.

A source stream in another Account or Region is refused with `SimFirehoseUnsimulatedSource`. This
Firehose reads the simulated Kinesis of its own scope, and a foreign ARN reaches nothing.

`SimFirehoseSourceReading` holds one `SimFirehoseSourceReader` per delivery stream that reads. The
reader is started before CreateDeliveryStream answers, and it opens every shard at the end of the
stream through `SimFirehoseSourceShards`. The place has to be taken then. A `LATEST` iterator stands
after the newest record on the shard when the iterator was made, so opening the shards at the first
read would step over the record that woke the delivery stream up.

`SimFirehoseSourcePoll` decides when the reader reads. Simulated Kinesis says when a record has been
put, through the same `streamActivity` a Lambda event source mapping watches, and the reader
schedules a read on the clock for the instant the simulation currently reads. Advancing time then
moves records from the stream into the buffer, and the same advance can carry that buffer past its
interval. A read scheduled off the clock would happen after the advance instead, leaving a test to
advance twice for one record.

Compare `src/service/lambda/event-source/poll/kinesis/`, which reads the same streams the same way
for a function. What a mapping does with a batch is most of that code. A batch belongs to one shard,
the function answers for it, and a failure sends the mapping back to a record it named. A delivery
stream answers for nothing. It buffers what every shard gave it and delivers on a bound, so the
checkpoint, the retry backoff and the per-shard poller have no counterpart here.

A read that fails stops the delivery stream reading and goes on `SimFirehoseSourceFailures`. The Role
is refused every time it asks, and going round again would record the same refusal for as long as the
simulation ran.

## Delivery

The delivery path lives under `delivery/`, and it is the part with no counterpart elsewhere in the
simulation.

`SimFirehoseDelivery` holds one `SimFirehoseDeliveryPipeline` per delivery stream. The pipeline takes
each arriving record through up to two buffers. A destination with a Lambda processor buffers for the
function first, on the processor's own hints. What the function gives back joins the buffers for the
Bucket.

`SimFirehoseDeliveryOutputs` holds the second set of buffers. Delivered records, failed records and
backed up source records are separate `SimFirehoseOutput`s, because they never share an Object.
Dynamic partitioning gives the delivered records an output for each set of partition key values. An
output reads its destination when a buffer is flushed, and records held across an `UpdateDestination`
go to the new one. A partitioned output keeps the prefix its records were sorted under, because the
new prefix can take keys that those records disagree on.

`SimFirehoseBuffer` decides when its records leave. The size bound is checked as each record arrives.
The interval bound is a task on `background.scheduleAt`, and advancing simulated time past the
interval dispatches it. The task is scheduled when a record lands on an empty buffer, because real
Firehose measures the interval from the first record. A buffer that fills first cancels that task and
flushes on the background scheduler, since real Firehose answers the producer before it writes
anything.

`SimFirehoseObjectWriter` makes the `PutObject`, as the destination's `RoleARN`. Simulated IAM then
applies to the write as `s3:PutObject` authorization does on real AWS, and the caller who put the
record needs no S3 permission. A write that failed is recorded on `SimFirehoseDeliveryFailures` and
swallowed. Real Firehose answered the `PutRecord` minutes earlier, and there is no caller left to
raise at.

`simFirehoseObjectKey` adds the delivery stream name, its version, the delivery instant and a random
string to a prefix. The prefix comes from `prefix/`. `SimFirehoseObjectPrefixes` parses the `Prefix`,
`ErrorOutputPrefix` and `CustomTimeZone` of a destination when the destination is read, and an
expression Firehose would refuse is refused at that call.

## Transformation

`processing/` holds what a destination does to its records. `SimFirehoseProcessing` is a parsed
`ProcessingConfiguration`, with at most one `SimFirehoseLambdaTransform` and a delimiter.

`SimFirehoseTransformer` sends a batch through the function and sorts what comes back.
`simFirehoseTransformBatches` cuts the batches, since records that arrived together can add up to more
than Lambda accepts in one invocation.
`simFirehoseInvocation` makes the attempts, `SimFirehoseTransformResponse` reads the answer, and
`sim-firehose-transform-error.ts` holds the codes and messages Firehose documents for each way it can
go wrong. A failure of the whole batch is recorded on `SimFirehoseTransformationFailures` as well as
delivered under the error output prefix. A single record the function marked `ProcessingFailed` is
only delivered, because the function did what it was asked.

## Commands

Command handlers live under `command/`, grouped by what they act on. `stream/` creates, lists,
describes and deletes, `record/` puts, `destination/` updates and `tag/` tags.

`mergedSimFirehoseDestination` merges an update onto the input the current destination was read from,
and reads the result as a new destination. An update is therefore held to the same rules as a create.

`SimFirehosePutCommands` asks the delivery stream's source to take the put before it takes it. Real
Firehose refuses `PutRecord` and `PutRecordBatch` on a delivery stream with a Kinesis source, since
the records it delivers are the ones on its stream.

`SimFirehoseDeliveryStreamAccess` is how every operation but `ListDeliveryStreams` and
`CreateDeliveryStream` reaches its delivery stream. It authorizes the action against the delivery
stream's ARN and then looks the delivery stream up, in that order, because that is the order real
IAM works in. A caller with no permission is refused for a delivery stream that was never created,
and hears the same refusal either way.

`CreateDeliveryStream` asks a second question through the shared `SimIamPassRoleAuthorizer`, whether
the caller may hand Firehose each Role the request names. Both the destination and the source are read first. A configuration this simulation cannot deliver to
is refused for what it is, whatever the caller may pass.

Every Firehose operation names its delivery stream by name, and nothing here reads an ARN back.
Compare `simKinesisRefLookupName`. It exists because a Kinesis request can name its stream either
way.

## CloudFormation

`cfn/` creates a delivery stream from an `AWS::KinesisFirehose::DeliveryStream` Resource, and
deletes it when the Stack comes down. `SimFirehoseCfnResourceFactory` dispatches on the Resource
type name, and `SimCfnFirehoseDeliveryStreamCreator` goes through `CreateDeliveryStream` itself. A
delivery stream a template deployed is therefore the same thing an SDK caller would have got.

`SimCfnFirehoseDeliveryStreamProperties` reads the shape of the template and nothing else. Whether
a name, a Bucket ARN or a set of buffering hints is allowed is decided by simulated Firehose, at the
command that reads it.

The CloudFormation layer reads the destinations a template declared and hands them all over
without choosing between them. Which destinations a delivery stream may have is decided by
`simFirehoseDestinationOf`, so the template door and the SDK door answer the same request the same
way.

`simCfnFirehoseSource` classifies the source before the command sees it. A `*SourceConfiguration`
property other than the Kinesis one and the DirectPut throughput hint skips the Resource.
`DeliveryStreamType` is no help there, since a template that leaves it out gets `DirectPut` by
default and the source property is what says where the records come from.

`simCfnFirehoseResourceCreation` decides what a refusal does to the Stack.
`SimFirehoseUnsimulatedDestination`, `SimFirehoseUnsimulatedSource` and
`SimFirehoseUnsimulatedFeature` become an
`Unsupported sim Firehose CloudFormation Resource` error, which sim CloudFormation records as a skip
and steps over. Every other `SimFirehoseError` fails the Resource, naming it, because a delivery
stream the template got wrong is a template to fix.

The `Ref` and `Fn::GetAtt` values live under
`src/service/cloudformation/resource/cfn/firehose/`, as every service's do.

`sim-cfn-firehose-delivery-stream-template.factory.ts` builds the Bucket, the delivery Role and the
delivery stream a test deploys. Its default is what CDK synthesizes for a `DeliveryStream` with an
`S3Bucket` destination.

## What is left out

`sdk/sim-firehose-sdk-command-router.ts` names the ten commands this service handles. Anything else
an intercepted client sends is refused with `SimSdkUnsupportedCommandError`. That covers the two
encryption operations.

Enhanced fan-out is left out on the source side. A delivery stream reads through `GetRecords`, which
is the shared throughput path every stream has, and simulated Kinesis has nothing else.

`SimFirehoseSourceShards` follows a resharded source. A shard read to its end gives way to its
children, once every parent of a child has been read.

`docs/services/firehose/README.md` is the user-facing page, and its **Divergences and limitations**
section is the full list.
