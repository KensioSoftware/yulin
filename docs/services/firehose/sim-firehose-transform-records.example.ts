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
