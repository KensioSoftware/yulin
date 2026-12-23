# Simulated Kinesis Data Firehose

Yulin simulates Kinesis Data Firehose delivery streams in memory. A stream accepts records directly
or reads them from simulated Kinesis, buffers them, and writes each completed buffer to simulated S3.
Advance simulated time to flush interval-based buffers without waiting in real time.

Firehose specific types are imported from the `@kensio/yulin/firehose` subpath.

## Putting a record and finding the Object

`simAws.firehose()` returns Firehose for the default account and region. Create the destination
bucket and delivery role before the delivery stream. Advance the clock past the buffering interval
to write the buffered records.

```typescript sim-firehose-put-and-deliver
/**
 * Putting an order event on a delivery stream and finding it in the Bucket.
 */

import {
  CreateDeliveryStreamCommand,
  PutRecordCommand,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateBucketCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws
  .s3()
  .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderArchiveRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "firehose.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrderArchiveRole",
    PolicyName: "ArchiveOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "s3:PutObject",
        Resource: "arn:aws:s3:::order-archive/*",
      },
    }),
  }),
);

await simAws.firehose().createDeliveryStream(
  new CreateDeliveryStreamCommand({
    DeliveryStreamName: "order-events",
    ExtendedS3DestinationConfiguration: {
      BucketARN: "arn:aws:s3:::order-archive",
      RoleARN: Role.Arn,
      BufferingHints: { IntervalInSeconds: 60 },
    },
  }),
);

const orderEvent = `${JSON.stringify({ id: "order-1" })}\n`;

await simAws.firehose().putRecord(
  new PutRecordCommand({
    DeliveryStreamName: "order-events",
    Record: { Data: new TextEncoder().encode(orderEvent) },
  }),
);

await simAws.clock().advanceBy({ seconds: 61 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// 2026/08/22/13/order-events-1-2026-08-22-13-51-01-92076704-cf4a-...
console.log(Contents?.[0]?.Key);
```

`PutRecord` returns a record ID immediately. The bucket remains empty until the buffer is delivered.

## Buffering

A delivery stream flushes when it reaches `SizeInMBs` or `IntervalInSeconds`, whichever comes first.
Firehose concatenates all records in the buffer into one S3 object. Add a newline to each record if
the object should contain separate lines.

`IntervalInSeconds` runs from the first record of a buffer. The default is 300 seconds and the
default size is 5 MB, as they are on real Firehose.

```typescript sim-firehose-buffering
/**
 * Three records inside one buffering window, and the single Object they land
 * in.
 */

import { text } from "node:stream/consumers";

import {
  CreateDeliveryStreamCommand,
  PutRecordBatchCommand,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { assertNonNullable } from "@kensio/smartass";

import { SimAws } from "@kensio/yulin";

/**
 * A Bucket, a delivery Role allowed the S3 actions given, and a delivery
 * stream writing into the one as the other.
 */
async function makeOrderArchive(
  simAws: SimAws,
  actions: readonly string[] = ["s3:PutObject"],
): Promise<void> {
  await simAws
    .s3()
    .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

  const { Role } = await simAws.iam().createRole(
    new CreateRoleCommand({
      RoleName: "OrderArchiveRole",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Principal: { Service: "firehose.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      }),
    }),
  );

  await simAws.iam().putRolePolicy(
    new PutRolePolicyCommand({
      RoleName: "OrderArchiveRole",
      PolicyName: "ArchiveOrders",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Action: actions,
          Resource: "arn:aws:s3:::order-archive/*",
        },
      }),
    }),
  );

  await simAws.firehose().createDeliveryStream(
    new CreateDeliveryStreamCommand({
      DeliveryStreamName: "order-events",
      ExtendedS3DestinationConfiguration: {
        BucketARN: "arn:aws:s3:::order-archive",
        RoleARN: Role.Arn,
        BufferingHints: { IntervalInSeconds: 60 },
      },
    }),
  );
}

const simAws = new SimAws();

await makeOrderArchive(simAws);

await simAws.firehose().putRecordBatch(
  new PutRecordBatchCommand({
    DeliveryStreamName: "order-events",
    Records: ["order-1", "order-2", "order-3"].map((id) => ({
      Data: new TextEncoder().encode(`${JSON.stringify({ id })}\n`),
    })),
  }),
);

await simAws.clock().advanceBy({ minutes: 2 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// 1
console.log(Contents?.length);

const object = await simAws.s3().getObject(
  new GetObjectCommand({
    Bucket: "order-archive",
    Key: Contents?.[0]?.Key,
  }),
);

assertNonNullable(object.Body, "The delivered Object has a body");

// {"id":"order-1"}
// {"id":"order-2"}
// {"id":"order-3"}
console.log(await text(object.Body));
```

A buffer that fills before its interval is delivered on the size instead. That delivery happens on
the background scheduler, the way real Firehose answers the producer before it writes anything.
`simAws.backgroundTasksComplete()` is what a test waits on for it.

## The Object key

Object keys contain the configured `Prefix`, UTC date path, delivery stream name, version, delivery
time, and a random suffix:

```
<Prefix>YYYY/MM/DD/HH/<delivery-stream-name>-<version>-YYYY-MM-DD-HH-MM-SS-<random>
```

A delivery stream with no `Prefix` gets the bare date path. The version starts at `1` and goes up by
one with each `UpdateDestination`. The date path uses the arrival time of the oldest record in the
Object. The timestamp in the name uses the delivery time. Both read simulated time, and setting the clock before
the put makes the prefix predictable.

A `Prefix` or `ErrorOutputPrefix` can carry expressions:

| Expression                           | Value                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `!{timestamp:yyyy/MM/dd}`            | The arrival time in a Java `DateTimeFormatter` pattern.                 |
| `!{firehose:random-string}`          | Eleven random characters, new for each Object.                          |
| `!{firehose:error-output-type}`      | `processing-failed`. It belongs in `ErrorOutputPrefix` only.            |
| `!{partitionKeyFromLambda:customer}` | A [partition key](#dynamic-partitioning) a transformation function set. |

A prefix with a `timestamp` expression replaces the date path. `CustomTimeZone` moves both forms and
the timestamp in the name out of UTC. As on real Firehose, a `Prefix` with an expression needs an `ErrorOutputPrefix`, and an
`ErrorOutputPrefix` with an expression needs `!{firehose:error-output-type}` among them.

`CompressionFormat` takes `GZIP`, and the key then ends in `.gz`. `FileExtension` replaces that
ending with one of your own.

## Transforming records with a Lambda function

A `Lambda` processor in `ProcessingConfiguration` sends each batch of records through a simulated
Lambda function before delivery. The function gets the event real Firehose sends, with each record's
data in base64. It answers for every `recordId` with a `result` of `Ok`, `Dropped` or
`ProcessingFailed`.

```typescript sim-firehose-transform-records
/**
 * Transforming records on their way to the Bucket, and finding the one that
 * failed under the error output prefix.
 */

import {
  CreateDeliveryStreamCommand,
  PutRecordBatchCommand,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand } from "@aws-sdk/client-lambda";
import { CreateBucketCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";
import type { SimFirehoseTransformEvent } from "@kensio/yulin/firehose";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws
  .s3()
  .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderPipelineRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: {
          Service: ["firehose.amazonaws.com", "lambda.amazonaws.com"],
        },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrderPipelineRole",
    PolicyName: "TransformAndArchive",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: ["s3:PutObject", "lambda:InvokeFunction"],
        Resource: "*",
      },
    }),
  }),
);

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "clean-orders",
    Runtime: "nodejs24.x",
    Handler: "index.handler",
    Role: Role.Arn,
    Code: {
      ZipFile: makeLambdaZipFileInput((event) => ({
        records: (event as SimFirehoseTransformEvent).records.map((record) => {
          const order = Buffer.from(record.data, "base64").toString("utf8");

          return {
            recordId: record.recordId,
            result: order.startsWith("{") ? "Ok" : "ProcessingFailed",
            data: Buffer.from(order.toUpperCase()).toString("base64"),
          };
        }),
      })),
    },
  }),
);

await simAws.firehose().createDeliveryStream(
  new CreateDeliveryStreamCommand({
    DeliveryStreamName: "order-events",
    ExtendedS3DestinationConfiguration: {
      BucketARN: "arn:aws:s3:::order-archive",
      RoleARN: Role.Arn,
      Prefix: "orders/!{timestamp:yyyy}/",
      ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
      BufferingHints: { IntervalInSeconds: 60, SizeInMBs: 1 },
      ProcessingConfiguration: {
        Enabled: true,
        Processors: [
          {
            Type: "Lambda",
            Parameters: [
              { ParameterName: "LambdaArn", ParameterValue: FunctionArn },
            ],
          },
          { Type: "AppendDelimiterToRecord" },
        ],
      },
    },
  }),
);

await simAws.firehose().putRecordBatch(
  new PutRecordBatchCommand({
    DeliveryStreamName: "order-events",
    Records: [
      { Data: new TextEncoder().encode('{"id":"order-1"}') },
      { Data: new TextEncoder().encode("not an order") },
    ],
  }),
);

// A minute for the function's buffer, and another for the Bucket's.
await simAws.clock().advanceBy({ minutes: 2 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// errors/processing-failed/order-events-1-...
// orders/2026/order-events-1-...
console.log(Contents?.map(({ Key }) => Key));
```

Records wait for the function first and for the Bucket afterwards. The processor's own
`BufferSizeInMBs` (1 MB) and `BufferIntervalInSeconds` (60 seconds) decide the first wait, and an
interval of `0` invokes the function as soon as records arrive. Advance the clock past both
intervals.

`Dropped` records are delivered nowhere. `ProcessingFailed` ones go under the error output prefix, as
lines of JSON with the original data in `rawData`. A `recordId` the function left out goes there too.

An invocation that fails is tried again up to `NumberOfRetries` times (3 by default). If the last
attempt fails, or the response cannot be read, every record of the batch goes under the error output
prefix. The batch is also recorded in `simAws.firehose().getTransformationFailures()`, with the error
code and the cause. That is the first place to look when a transformed record is missing.

An `AppendDelimiterToRecord` processor puts a newline (or its `Delimiter`) after every record. It
runs after the function, and works without one.

Setting `S3BackupMode` to `Enabled` with an `S3BackupConfiguration` writes every record as it arrived
to a second destination.

## Dynamic partitioning

With `DynamicPartitioningConfiguration` enabled, a transformation function chooses the prefix of each
record. It returns `metadata.partitionKeys` beside the record's data, and the `Prefix` names the keys:

```
Prefix: "customer=!{partitionKeyFromLambda:customer}/"
```

Each set of key values has a buffer and an Object of its own. A record with no value for a key goes
under the error output prefix. Partitioning needs a `SizeInMBs` of at least 64, and 128 is the
default.

## Updating the destination

`UpdateDestination` changes the fields it names and keeps the others. It takes the
`CurrentDeliveryStreamVersionId` that `DescribeDeliveryStream` reports, and an old version raises
`ConcurrentModificationException`. Records already buffered are delivered to the updated destination.
Records already sorted by partition key keep the prefix they were sorted under.

Dynamic partitioning is fixed when the delivery stream is created, and a source backup cannot be
switched off once it is on. An update asking for either raises `InvalidArgumentException`.

## Reading from a Kinesis stream

A delivery stream can read records from simulated Kinesis. Create it with a
`DeliveryStreamType` of `KinesisStreamAsSource` and a `KinesisStreamSourceConfiguration` naming the
stream and its read role. Records added after the delivery stream is created are buffered and sent
to S3.

```typescript sim-firehose-kinesis-source
/**
 * An order event put on a Kinesis stream, and the Object the delivery stream
 * reading that stream wrote it into.
 */

import { CreateDeliveryStreamCommand } from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateStreamCommand,
  DescribeStreamSummaryCommand,
  PutRecordCommand,
} from "@aws-sdk/client-kinesis";
import { CreateBucketCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws
  .s3()
  .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

await simAws
  .kinesis()
  .createStream(
    new CreateStreamCommand({ StreamName: "orders", ShardCount: 2 }),
  );

const { StreamDescriptionSummary } = await simAws
  .kinesis()
  .describeStreamSummary(
    new DescribeStreamSummaryCommand({ StreamName: "orders" }),
  );

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "OrderArchiveRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "firehose.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "OrderArchiveRole",
    PolicyName: "ArchiveOrders",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "s3:PutObject",
          Resource: "arn:aws:s3:::order-archive/*",
        },
        {
          Effect: "Allow",
          Action: [
            "kinesis:DescribeStream",
            "kinesis:GetShardIterator",
            "kinesis:GetRecords",
          ],
          Resource: StreamDescriptionSummary.StreamARN,
        },
      ],
    }),
  }),
);

await simAws.firehose().createDeliveryStream(
  new CreateDeliveryStreamCommand({
    DeliveryStreamName: "order-events",
    DeliveryStreamType: "KinesisStreamAsSource",
    KinesisStreamSourceConfiguration: {
      KinesisStreamARN: StreamDescriptionSummary.StreamARN,
      RoleARN: Role.Arn,
    },
    ExtendedS3DestinationConfiguration: {
      BucketARN: "arn:aws:s3:::order-archive",
      RoleARN: Role.Arn,
      BufferingHints: { IntervalInSeconds: 60 },
    },
  }),
);

const orderEvent = `${JSON.stringify({ id: "order-1" })}\n`;

await simAws.kinesis().putRecord(
  new PutRecordCommand({
    StreamName: "orders",
    PartitionKey: "order-1",
    Data: new TextEncoder().encode(orderEvent),
  }),
);

await simAws.clock().advanceBy({ seconds: 60 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// 1
console.log(Contents?.length);
```

Every shard of the stream is read, so records spread across partition keys all arrive. The Object
holds the record data as it was put on the stream. Firehose delivers those bytes and nothing else
about the Kinesis record.

Reading starts at the end of the stream when the delivery stream is created. Real Firehose starts
there too. A record put before that stays on the stream for whatever else is reading it.

The read happens on the clock. A record put on the stream is read when simulated time next moves, so
one `advanceBy` past the buffering interval covers both halves. `simAws.backgroundTasksComplete()`
does not move simulated time and leaves the record on the stream.

`DescribeDeliveryStream` reports the stream, the Role and the instant reading started under
`Source.KinesisStreamSourceDescription`. `PutRecord` and `PutRecordBatch` on a delivery stream with a
Kinesis source raise `InvalidArgumentException`, as they do on real Firehose. Put the record onto the
stream instead.

Deleting the delivery stream stops it reading. Records put afterwards stay on the stream.

## Permissions

Every Firehose operation authorizes against the `firehose:` action of the same name, on the ARN of
the delivery stream it names. `ListDeliveryStreams` names none, and authorizes against `*`.

Creating a delivery stream hands Firehose the destination `RoleARN`, along with the Roles of a source
backup, a Lambda processor and a Kinesis source where it has them. `CreateDeliveryStream` authorizes
`iam:PassRole` against each of them. `UpdateDestination` does the same for the Roles it names, and for the Role of a
source backup it switches on. See [passing a Role to a service](https://yulinsim.dev/services/iam/#passing-a-role-to-a-service) in the IAM docs.

Delivery uses the delivery stream's `RoleARN`, not the identity that called `PutRecord`. The role
needs `s3:PutObject` on the destination. Failed writes appear in `getDeliveryFailures()`. The same
role needs `lambda:InvokeFunction` on a transformation function, unless the processor has a `RoleArn`
parameter of its own.

A policy can read the delivery stream's tags through `aws:ResourceTag`. `aws:RequestTag` and
`aws:TagKeys` apply to `CreateDeliveryStream` and `TagDeliveryStream`. Creating a delivery stream with
tags also needs `firehose:TagDeliveryStream`.

```typescript sim-firehose-permissions
/**
 * A delivery Role that cannot write to the Bucket, and where the failure shows
 * up.
 */

import {
  CreateDeliveryStreamCommand,
  PutRecordCommand,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateBucketCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";

/**
 * A Bucket, a delivery Role allowed the S3 actions given, and a delivery
 * stream writing into the one as the other.
 */
async function makeOrderArchive(
  simAws: SimAws,
  actions: readonly string[] = ["s3:PutObject"],
): Promise<void> {
  await simAws
    .s3()
    .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

  const { Role } = await simAws.iam().createRole(
    new CreateRoleCommand({
      RoleName: "OrderArchiveRole",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Principal: { Service: "firehose.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      }),
    }),
  );

  await simAws.iam().putRolePolicy(
    new PutRolePolicyCommand({
      RoleName: "OrderArchiveRole",
      PolicyName: "ArchiveOrders",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Action: actions,
          Resource: "arn:aws:s3:::order-archive/*",
        },
      }),
    }),
  );

  await simAws.firehose().createDeliveryStream(
    new CreateDeliveryStreamCommand({
      DeliveryStreamName: "order-events",
      ExtendedS3DestinationConfiguration: {
        BucketARN: "arn:aws:s3:::order-archive",
        RoleARN: Role.Arn,
        BufferingHints: { IntervalInSeconds: 60 },
      },
    }),
  );
}

const simAws = new SimAws();

// The Role may read the Bucket, and it may not write to it.
await makeOrderArchive(simAws, ["s3:GetObject", "s3:ListBucket"]);

await simAws.firehose().putRecord(
  new PutRecordCommand({
    DeliveryStreamName: "order-events",
    Record: { Data: new TextEncoder().encode("one\n") },
  }),
);

await simAws.clock().advanceBy({ minutes: 2 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// 0
console.log(Contents?.length ?? 0);

const [failure] = simAws.firehose().getDeliveryFailures();

// order-events could not write 1 record to order-archive
console.log(
  `${failure?.deliveryStreamName} could not write ` +
    `${failure?.recordCount} record to ${failure?.bucketName}`,
);

// true
console.log(failure?.wasRefused);
```

The source `RoleARN` is a second Role, and reading is authorized against it in the same way. A Role
that cannot read the stream stops the delivery stream reading, and the failure goes to
`getSourceFailures()`. There is one of those per delivery stream at most. The Role is refused every
time it asks, and going round again would record the same refusal for as long as the simulation ran.

A failure carries the delivery stream, the Bucket, the key it tried, how many records were in the
buffer, the Role it wrote as and the error itself. A source failure carries the delivery stream, the
stream ARN, the Role it read as and the error. `wasRefused` separates an IAM denial from a
delivery that broke some other way. A denial is recorded quietly, since removing `s3:PutObject` is
what a test checking the denial does. Anything else is also warned about on the console.

## Deploying from CloudFormation

`AWS::KinesisFirehose::DeliveryStream` deploys a delivery stream. `DeliveryStreamName`,
`DeliveryStreamType`, `ExtendedS3DestinationConfiguration`, `S3DestinationConfiguration`,
`KinesisStreamSourceConfiguration` and `Tags` are read. A `Ref` gives the delivery stream name and
`Fn::GetAtt` on `Arn` gives the ARN, the way real CloudFormation publishes them.

A CDK `DeliveryStream` with an `S3Bucket` destination synthesizes this resource, its delivery role,
and the role policy. Deploy that synthesized template directly into simulated CloudFormation.

```typescript sim-firehose-cloudformation
/**
 * Deploying a delivery stream from a template and putting a record onto it.
 */

import { PutRecordCommand } from "@aws-sdk/client-firehose";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "orders-stack",
  template: {
    Resources: {
      OrderArchive: {
        Type: "AWS::S3::Bucket",
        Properties: { BucketName: "order-archive" },
      },
      DeliveryRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          AssumeRolePolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "firehose.amazonaws.com" },
                Action: "sts:AssumeRole",
              },
            ],
          },
          Policies: [
            {
              PolicyName: "ArchiveOrders",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Effect: "Allow",
                    Action: "s3:PutObject",
                    Resource: "arn:aws:s3:::order-archive/*",
                  },
                ],
              },
            },
          ],
        },
      },
      OrderEvents: {
        Type: "AWS::KinesisFirehose::DeliveryStream",
        Properties: {
          DeliveryStreamName: "order-events",
          DeliveryStreamType: "DirectPut",
          ExtendedS3DestinationConfiguration: {
            BucketARN: { "Fn::GetAtt": ["OrderArchive", "Arn"] },
            RoleARN: { "Fn::GetAtt": ["DeliveryRole", "Arn"] },
            Prefix: "orders/",
            BufferingHints: { IntervalInSeconds: 60, SizeInMBs: 1 },
          },
        },
      },
    },
    Outputs: {
      DeliveryStreamArn: { Value: { "Fn::GetAtt": ["OrderEvents", "Arn"] } },
    },
  },
});

await stack.waitForDeployComplete();

// arn:aws:firehose:us-east-1:<account>:deliverystream/order-events
console.log(stack.outputs.get("DeliveryStreamArn")?.value);

await simAws.firehose().putRecord(
  new PutRecordCommand({
    DeliveryStreamName: "order-events",
    Record: { Data: new TextEncoder().encode('{"id":"order-1"}\n') },
  }),
);

await simAws.clock().advanceBy({ minutes: 2 });

const { Contents } = await simAws
  .s3()
  .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

// orders/2026/08/22/13/order-events-1-2026-08-22-13-51-01-92076704-cf4a-...
console.log(Contents?.[0]?.Key);
```

Both S3 destination properties are read, and a template declaring both is refused, the same as a
`CreateDeliveryStream` request carrying both.

The Bucket and the Role are named by ARN. A stack declaring all three deploys a delivery stream that
writes into the Bucket beside it, as the Role beside it, and a Role without `s3:PutObject` fails the
delivery the same way one created through `CreateDeliveryStream` does. Deleting the stack deletes the
delivery stream.

A delivery stream the template does not name is named after the stack, the logical ID and a tail
derived from both, as real CloudFormation names one. The name is trimmed to the 64 characters
Firehose allows, and [the CloudFormation docs](https://yulinsim.dev/services/cloudformation/#names-cloudformation-generates "Names CloudFormation generates")
cover how the two parts share what is left.

Lambda processors, prefixes, GZIP compression, dynamic partitioning and a source backup all deploy
with the behaviour described above. The parts this simulation has no behaviour for are recorded in
`stack.ignoredProperties`, and the delivery stream deploys without them. They include
`DeliveryStreamEncryptionConfigurationInput`, `DirectPutSourceConfiguration`,
`DataFormatConversionConfiguration`, a compression other than GZIP, each unsimulated processor, and
the `CloudWatchLoggingOptions` CDK writes into every destination.

A `DeliveryStreamType` of `KinesisStreamAsSource` deploys as well. The
`KinesisStreamSourceConfiguration` names the stream by ARN and the Role to read it as, and a stack
declaring the stream beside the delivery stream archives what a producer puts on it.

A delivery stream with an unsupported source or destination is recorded in
`stack.skippedResources`, while the rest of the stack deploys. This includes destinations other than
S3 and unsupported source properties such as
`MSKSourceConfiguration` or `DatabaseSourceConfiguration`. The source property is what the skip is
decided on, because a template that leaves `DeliveryStreamType` out gets `DirectPut` by default. A
transformation function in another account or region, and a prefix this simulation cannot write, skip
the delivery stream too.

## SDK interception

`SimSdk` intercepts a `FirehoseClient`, so application code that constructs its own client reaches
the simulation without being handed one.

```typescript sim-firehose-sdk-interception
/**
 * Application code sending to its own FirehoseClient, answered by the
 * simulation.
 */

import {
  CreateDeliveryStreamCommand,
  FirehoseClient,
  PutRecordCommand,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateBucketCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";

import type { SimAws } from "@kensio/yulin";
import { SimSdk } from "@kensio/yulin/sdk";

/**
 * A Bucket, a delivery Role allowed the S3 actions given, and a delivery
 * stream writing into the one as the other.
 */
async function makeOrderArchive(
  simAws: SimAws,
  actions: readonly string[] = ["s3:PutObject"],
): Promise<void> {
  await simAws
    .s3()
    .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));

  const { Role } = await simAws.iam().createRole(
    new CreateRoleCommand({
      RoleName: "OrderArchiveRole",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Principal: { Service: "firehose.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      }),
    }),
  );

  await simAws.iam().putRolePolicy(
    new PutRolePolicyCommand({
      RoleName: "OrderArchiveRole",
      PolicyName: "ArchiveOrders",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: {
          Effect: "Allow",
          Action: actions,
          Resource: "arn:aws:s3:::order-archive/*",
        },
      }),
    }),
  );

  await simAws.firehose().createDeliveryStream(
    new CreateDeliveryStreamCommand({
      DeliveryStreamName: "order-events",
      ExtendedS3DestinationConfiguration: {
        BucketARN: "arn:aws:s3:::order-archive",
        RoleARN: Role.Arn,
        BufferingHints: { IntervalInSeconds: 60 },
      },
    }),
  );
}

using simSdk = new SimSdk();

simSdk.intercept(FirehoseClient);
simSdk.intercept(S3Client);

await makeOrderArchive(simSdk.simAws);

const firehose = new FirehoseClient({ region: "us-east-1" });
const s3 = new S3Client({ region: "us-east-1" });

await firehose.send(
  new PutRecordCommand({
    DeliveryStreamName: "order-events",
    Record: { Data: new TextEncoder().encode("one\n") },
  }),
);

await simSdk.simAws.clock().advanceBy({ minutes: 2 });

const { Contents } = await s3.send(
  new ListObjectsV2Command({ Bucket: "order-archive" }),
);

// 1
console.log(Contents?.length);
```

## Supported commands

| Command                     | Notes                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `CreateDeliveryStream`      | A name already in use raises `ResourceInUseException`. Authorizes `iam:PassRole` on each Role it names. |
| `DeleteDeliveryStream`      | The name is free again at once. Whatever was buffered goes with it.                                     |
| `ListDeliveryStreams`       | Sorted by name, paged with `Limit` and `ExclusiveStartDeliveryStreamName`.                              |
| `DescribeDeliveryStream`    | Reports the one destination, the version, and a Kinesis source under `Source`.                          |
| `UpdateDestination`         | Takes `ExtendedS3DestinationUpdate` or `S3DestinationUpdate`, and raises the version by one.            |
| `PutRecord`                 | Records up to 1,000 KiB. Refused on a Kinesis-sourced delivery stream.                                  |
| `PutRecordBatch`            | Up to 500 records and 4 MiB, and refused on a Kinesis-sourced one too. `FailedPutCount` is always zero. |
| `TagDeliveryStream`         | Up to 50 tags on a delivery stream.                                                                     |
| `UntagDeliveryStream`       | A key the delivery stream has no tag for is passed over.                                                |
| `ListTagsForDeliveryStream` | Paged with `Limit` and `ExclusiveStartTagKey`.                                                          |

`StartDeliveryStreamEncryption`, `StopDeliveryStreamEncryption` and anything else are refused on send
with `SimSdkUnsupportedCommandError`.

## Divergences and limitations

- **S3 is the only destination.** `RedshiftDestinationConfiguration`,
  `ElasticsearchDestinationConfiguration`, the two OpenSearch ones,
  `SplunkDestinationConfiguration`, `HttpEndpointDestinationConfiguration`,
  `IcebergDestinationConfiguration` and `SnowflakeDestinationConfiguration` are each refused by name
  at `CreateDeliveryStream`. A delivery stream created against one of them would take records and
  drop them, and a test asserting on an empty Bucket would blame the code under test.
  `S3DestinationConfiguration` and `ExtendedS3DestinationConfiguration` are both read, and a
  request carrying both is refused with `InvalidArgumentException`, the way real Firehose refuses a
  request naming more than one destination. Either way the delivery stream describes back through
  `ExtendedS3DestinationDescription`, which is the shape carrying every field read here.
  `S3DestinationDescription` is always absent.
- **`DirectPut` and `KinesisStreamAsSource` are the two sources.** Every other
  `DeliveryStreamType`, such as `MSKAsSource` and `DatabaseAsSource`, is refused by name. A source
  stream in another account or region is refused as well, since a simulated Firehose reads the
  simulated Kinesis of its own scope.
- **A source stream is read through `GetRecords`.** Enhanced fan-out is absent from simulated
  Kinesis as well. `RetryOptions` on the destination is read and stored, and nothing here fails a
  read in a way that would use it. A read that fails stops the delivery stream instead, and the
  failure goes to `getSourceFailures()`.
- **A source stream keeps the shards it was created with.** Simulated Kinesis does not reshard, so
  the shards a delivery stream opens when it is created are the ones it reads for its life.
- **A delivery stream a template cannot deploy is skipped.** A destination other than S3, a source
  outside the two simulated, and a source property such as `MSKSourceConfiguration` or
  `DatabaseSourceConfiguration`, each leave the Resource in `stack.skippedResources` while the rest
  of the stack deploys. See [deploying from CloudFormation](#deploying-from-cloudformation).
- **A delivery stream is `ACTIVE` as soon as it exists.** Real Firehose reports `CREATING` for a
  minute or so, and a status a test has to poll through earns its keep only where something is
  being brought up. `DELETING` is absent for the same reason.
- **Lambda and `AppendDelimiterToRecord` are the processors that run.** `MetadataExtraction`,
  `RecordDeAggregation`, `Decompression` and `CloudWatchLogProcessing` are refused by name at
  `CreateDeliveryStream`. A partition key can come from a function and never from a jq query. A
  `!{partitionKeyFromQuery:...}` expression in a deployed template is written into the key as it
  stands.
- **A transformation function is in the delivery stream's own account and region.** One anywhere else
  is refused by name.
- **Retries of a transformation take no simulated time.** They follow one another at once, and the
  function's timeout is the one simulated Lambda applies.
- **Objects are uncompressed or GZIP.** `Snappy`, `ZIP` and `HADOOP_SNAPPY`, and the Parquet and ORC
  conversion of `DataFormatConversionConfiguration`, are refused by name.
- **Timestamp patterns take the common letters.** Year, month, day, hour, minute, second, fraction,
  weekday and AM/PM letters are written. A pattern with another letter (such as a week number or a
  zone offset) is refused by name.
- **Dynamic partitions are unlimited.** Real Firehose allows 500 active partitions by default, and
  sends records past that to the error output.
- **Server-side encryption is absent.** `DeliveryStreamEncryptionConfigurationInput` is ignored, and
  `Encrypted` is false on every put.
- **A failed delivery is recorded once.** Real Firehose goes on retrying a write to S3 for up to 24
  hours. A buffer that failed here goes straight to `getDeliveryFailures()`.
- **Throughput is unlimited.** Real Firehose takes a fixed number of records and bytes a second per
  delivery stream, and refuses past that with `ServiceUnavailableException`. Nothing here counts.
  `FailedPutCount` on `PutRecordBatch` is always zero for the same reason. Real Firehose fails one
  record of a batch for throughput limits and internal faults, and both are absent here. The
  per-record response shape is still what a consumer of the response reads.
