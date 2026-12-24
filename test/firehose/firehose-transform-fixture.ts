/**
 * The parts a Firehose record transformation test needs: a function to
 * transform records with, a delivery Role allowed to invoke it, and a delivery
 * stream naming it in a Lambda processor.
 */

import { PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand } from "@aws-sdk/client-lambda";
import { PutRecordBatchCommand } from "@aws-sdk/client-firehose";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimFirehoseS3DestinationInput } from "../../src/service/firehose/destination/sim-firehose-s3-destination.js";
import type { SimFirehoseProcessor } from "../../src/service/firehose/processing/sim-firehose-processing.command.js";
import type { SimFirehoseTransformEvent } from "../../src/service/firehose/processing/sim-firehose-transform-event.types.js";
import { simIamPolicyDocumentFactory } from "../../src/service/iam/policy/sim-iam-policy-document.factory.js";
import { makeLambdaZipFileInput } from "../../src/service/lambda/function/code/lambda-zip-file-input.js";
import {
  type FirehoseDelivery,
  makeFirehoseDelivery,
} from "./firehose-delivery-fixture.js";

export const transformFunctionName = "order-cleaner";

/**
 * What a transformation test's function does with one event.
 */
export type FirehoseTransformHandler = (
  event: SimFirehoseTransformEvent,
) => unknown;

/**
 * What a function answers with for one record.
 */
export interface TransformedRecord {
  readonly recordId: string;
  readonly result: string;
  readonly data: string;
}

interface FirehoseTransformOptions {
  readonly handler: FirehoseTransformHandler;
  readonly parameters?: Readonly<Record<string, string>>;
  readonly processors?: readonly SimFirehoseProcessor[];
  readonly prefix?: string;
  readonly destination?: SimFirehoseS3DestinationInput;

  /** Whether the delivery Role may invoke the function, which it may by default. */
  readonly mayInvoke?: boolean;
}

/**
 * The ARN of the function a transformation test invokes.
 */
export function transformFunctionArn(simAws: SimAws): string {
  return (
    `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}` +
    `:function:${transformFunctionName}`
  );
}

/**
 * Create the function a delivery stream transforms its records with.
 */
export async function makeTransformFunction(
  simAws: SimAws,
  handler: FirehoseTransformHandler,
): Promise<void> {
  const code = makeLambdaZipFileInput((event) =>
    handler(event as SimFirehoseTransformEvent),
  );

  await simAws.lambda().createFunction(
    new CreateFunctionCommand({
      FunctionName: transformFunctionName,
      Role: `arn:aws:iam::${simAws.defaultAccountId}:root`,
      Code: { ZipFile: code },
    }),
  );
}

/**
 * Make a delivery stream that puts its records through a function, buffering
 * for the function for a minute and for the Bucket for another.
 */
export async function makeFirehoseTransform(
  simAws: SimAws,
  options: FirehoseTransformOptions,
): Promise<FirehoseDelivery> {
  await makeTransformFunction(simAws, options.handler);

  const parameters = Object.entries(options.parameters ?? {}).map(
    ([ParameterName, ParameterValue]) => ({ ParameterName, ParameterValue }),
  );
  const delivery = await makeFirehoseDelivery(simAws, {
    prefix: options.prefix ?? "orders/",
    destination: {
      ...options.destination,
      ProcessingConfiguration: {
        Enabled: true,
        Processors: [
          {
            Type: "Lambda",
            Parameters: [
              {
                ParameterName: "LambdaArn",
                ParameterValue: transformFunctionArn(simAws),
              },
              ...parameters,
            ],
          },
          ...(options.processors ?? []),
        ],
      },
    },
  });

  if (options.mayInvoke !== false) {
    const policy = simIamPolicyDocumentFactory.make({
      Statement: {
        Action: "lambda:InvokeFunction",
        Resource: transformFunctionArn(simAws),
      },
    });
    await simAws.iam().putRolePolicy(
      new PutRolePolicyCommand({
        RoleName: "OrderArchiveDeliveryRole",
        PolicyName: "InvokeTransform",
        PolicyDocument: policy,
      }),
    );
  }

  return delivery;
}

/**
 * Put lines of text onto the delivery stream as a batch.
 */
export async function putLines(
  simAws: SimAws,
  ...lines: readonly string[]
): Promise<void> {
  const records = lines.map((line) => ({ Data: Buffer.from(line) }));

  await simAws.firehose().putRecordBatch(
    new PutRecordBatchCommand({
      DeliveryStreamName: "order-events",
      Records: records,
    }),
  );
}

/**
 * The text a record of a transformation event carries.
 */
export function recordText(record: { readonly data: string }): string {
  return Buffer.from(record.data, "base64").toString("utf8");
}

/**
 * Answer for one record, delivering the text given in its place.
 */
export function transformedTo(
  recordId: string,
  text: string,
): TransformedRecord {
  return {
    recordId,
    result: "Ok",
    data: Buffer.from(text).toString("base64"),
  };
}
