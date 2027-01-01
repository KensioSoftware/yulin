import { PutRecordCommand } from "@aws-sdk/client-firehose";
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringEndsWith,
  assertStringStartsWith,
  assertTypeString,
} from "@kensio/smartass";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, it } from "vitest";

/**
 * Slower local integration test. Calls the real CDK CLI to synth the output
 * template file to pass to sim CloudFormation, so the template under test is
 * one CDK actually produced rather than one written by hand.
 */
import { simS3BodyToBuffer } from "../../../s3/storage/s3-body-buffer.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { TestCdkProject } from "../../../../util/filesystem/test-cdk-project.js";

const accountIdOneOnes = "111111111111";

describe("Sim CDK Firehose delivery stream deployment local integration", () => {
  it("deploys a CDK delivery stream that archives into its Bucket", async () => {
    // Given a CDK stack with a Bucket and an unnamed delivery stream writing
    // into it, which is the whole of what a CDK project declares here. CDK
    // synthesizes the delivery Role, its policy and the extended S3
    // destination around those two lines.
    const cdkProject = new TestCdkProject();
    await cdkProject.writeCdkAppFile(
      `
import * as cdk from "aws-cdk-lib/core";
import * as firehose from "aws-cdk-lib/aws-kinesisfirehose";
import * as s3 from "aws-cdk-lib/aws-s3";

const app = new cdk.App();
const stack = new cdk.Stack(app, "TestStack", {
  env: { account: "111111111111", region: "eu-west-2" },
});

const orderArchive = new s3.Bucket(stack, "OrderArchive", {
  bucketName: "cdk-order-archive",
});

const orderEvents = new firehose.DeliveryStream(stack, "OrderEvents", {
  destination: new firehose.S3Bucket(orderArchive, {
    dataOutputPrefix: "orders/",
    bufferingInterval: cdk.Duration.seconds(60),
    bufferingSize: cdk.Size.mebibytes(1),
  }),
});

new cdk.CfnOutput(stack, "OrderEventsName", {
  value: orderEvents.deliveryStreamName,
});

new cdk.CfnOutput(stack, "OrderEventsArn", {
  value: orderEvents.deliveryStreamArn,
});

app.synth();
      `,
    );

    // And we synth the CDK template.
    const cdkOutDirectory = await cdkProject.synth();

    // When we deploy the synthesized template into the account and region the
    // CDK app declares, with no hand-editing of the
    // AWS::KinesisFirehose::DeliveryStream Resource CDK emits.
    const simAws = new SimAws();
    const scoped = simAws.account(accountIdOneOnes).region("eu-west-2");
    const stack = await scoped
      .cloudFormation()
      .deployTemplateFile(
        path.join(cdkOutDirectory, "TestStack.template.json"),
      );
    await simAws.backgroundTasksComplete();

    // Then the name CDK output carries is the deployed delivery stream, named
    // after the stack and the logical ID because the template did not name it.
    const deliveryStreamName = stack.outputs.get("OrderEventsName")?.value;
    assertTypeString(deliveryStreamName);
    assertStringStartsWith(deliveryStreamName, "TestStack-OrderEvents");
    assertIdentical(
      stack.outputs.get("OrderEventsArn")?.value,
      `arn:aws:firehose:eu-west-2:${accountIdOneOnes}:deliverystream/${
        deliveryStreamName
      }`,
    );

    // And a record put onto it reaches the deployed Bucket, under the prefix
    // the CDK destination declared, once the buffering interval passes.
    await scoped.firehose().putRecord(
      new PutRecordCommand({
        DeliveryStreamName: deliveryStreamName,
        Record: { Data: new TextEncoder().encode('{"id":"order-1"}\n') },
      }),
    );

    await simAws.clock().advanceBy({ minutes: 2 });

    const { Contents } = await scoped
      .s3()
      .listObjectsV2(new ListObjectsV2Command({ Bucket: "cdk-order-archive" }));

    assertArrayLength(Contents ?? [], 1);
    assertStringStartsWith(Contents?.[0]?.Key ?? "", "orders/");
  });

  it("transforms, compresses and backs up as a CDK destination declares", async () => {
    // Given a CDK stack whose destination runs a Lambda processor, compresses
    // with GZIP and backs up the records it was sent.
    const cdkProject = new TestCdkProject();
    await cdkProject.writeCdkAppFile(
      `
import * as cdk from "aws-cdk-lib/core";
import * as firehose from "aws-cdk-lib/aws-kinesisfirehose";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";

const app = new cdk.App();
const stack = new cdk.Stack(app, "TestStack", {
  env: { account: "111111111111", region: "eu-west-2" },
});

const orderArchive = new s3.Bucket(stack, "OrderArchive", {
  bucketName: "cdk-order-archive",
});

const cleaner = new lambda.Function(stack, "Cleaner", {
  runtime: lambda.Runtime.NODEJS_24_X,
  handler: "index.handler",
  code: lambda.Code.fromInline(
    "exports.handler = async (event) => ({ records: event.records.map(" +
      "({ recordId, data }) => ({ recordId, result: 'Ok', data: Buffer.from(" +
      "Buffer.from(data, 'base64').toString().toUpperCase()).toString('base64') })) });",
  ),
});

new firehose.DeliveryStream(stack, "OrderEvents", {
  deliveryStreamName: "order-events",
  destination: new firehose.S3Bucket(orderArchive, {
    dataOutputPrefix: "orders/!{timestamp:yyyy}/",
    errorOutputPrefix: "errors/!{firehose:error-output-type}/",
    compression: firehose.Compression.GZIP,
    processors: [
      new firehose.LambdaFunctionProcessor(cleaner, {
        bufferInterval: cdk.Duration.seconds(60),
        bufferSize: cdk.Size.mebibytes(1),
        retries: 1,
      }),
      new firehose.AppendDelimiterToRecordProcessor(),
    ],
    s3Backup: { bucket: orderArchive, dataOutputPrefix: "source/" },
  }),
});

app.synth();
      `,
    );
    const cdkOutDirectory = await cdkProject.synth();

    // When it is deployed and a record is put, on a date well away from a
    // change of year.
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-06-15T12:00:00.000Z")),
    });
    const scoped = simAws.account(accountIdOneOnes).region("eu-west-2");
    await scoped
      .cloudFormation()
      .deployTemplateFile(
        path.join(cdkOutDirectory, "TestStack.template.json"),
      );
    await simAws.backgroundTasksComplete();
    await scoped.firehose().putRecord(
      new PutRecordCommand({
        DeliveryStreamName: "order-events",
        Record: { Data: new TextEncoder().encode("order-1") },
      }),
    );
    await simAws.clock().advanceBy({ minutes: 11 });

    // Then the Bucket holds the record as the function wrote it, under the
    // evaluated prefix, and the record as it was put.
    const { Contents = [] } = await scoped
      .s3()
      .listObjectsV2(new ListObjectsV2Command({ Bucket: "cdk-order-archive" }));
    const keys = Contents.map((object) => object.Key ?? "");
    const delivered = keys.find((key) => key.startsWith("orders/2026/"));

    assertArrayLength(keys, 2);
    assertStringStartsWith(
      keys.find((key) => key.startsWith("source/")) ?? "",
      "source/",
    );
    assertStringEndsWith(delivered ?? "", ".gz");

    const { Body } = await scoped
      .s3()
      .getObject(
        new GetObjectCommand({ Bucket: "cdk-order-archive", Key: delivered }),
      );
    assertNonNullable(Body);
    assertIdentical(
      gunzipSync(await simS3BodyToBuffer(Body)).toString("utf8"),
      "ORDER-1\n",
    );
    assertArrayEmpty(scoped.firehose().getTransformationFailures());
  });
});
