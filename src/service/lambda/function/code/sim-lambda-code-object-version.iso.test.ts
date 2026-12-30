import {
  InvokeCommand,
  UpdateFunctionCodeCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateBucketCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import { makeLambdaCodeZip } from "./make-lambda-code-zip.js";

interface VersionedCode {
  readonly location: { readonly S3Bucket: string; readonly S3Key: string };
  readonly versionIds: readonly string[];
}

/**
 * A versioned bucket holding a build that answers 1, overwritten by one that
 * answers 2.
 */
async function overwrittenCode(simAws: SimAws): Promise<VersionedCode> {
  const S3Bucket = `code-${faker.string.uuid()}`;
  const S3Key = `${faker.string.uuid()}.zip`;
  const versionIds: string[] = [];
  await simAws.s3().createBucket(new CreateBucketCommand({ Bucket: S3Bucket }));
  await simAws.s3().putBucketVersioning(
    new PutBucketVersioningCommand({
      Bucket: S3Bucket,
      VersioningConfiguration: { Status: "Enabled" },
    }),
  );

  for (const answer of [1, 2]) {
    const Body = makeLambdaCodeZip(
      `exports.handler = async () => ${String(answer)};`,
    );
    // oxlint-disable-next-line no-await-in-loop -- the second build overwrites the first.
    const { VersionId } = await simAws.s3().putObject(
      new PutObjectCommand({
        Bucket: S3Bucket,
        Key: S3Key,
        Body,
      }),
    );
    assertNonNullable(VersionId);
    versionIds.push(VersionId);
  }

  return { location: { S3Bucket, S3Key }, versionIds };
}

async function answerOf(
  simAws: SimAws,
  functionName: string,
): Promise<unknown> {
  const { Payload } = await simAws
    .lambda()
    .invoke(new InvokeCommand({ FunctionName: functionName }));
  assertNonNullable(Payload);

  return JSON.parse(Buffer.from(Payload).toString()) as unknown;
}

describe("Lambda code S3 object version", () => {
  it("runs the version a request names", async () => {
    // Given a build overwritten by a later one.
    const simAws = new SimAws();
    const { location, versionIds } = await overwrittenCode(simAws);

    // When a function is created from the first.
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Code: {
          ZipFile: undefined,
          ...location,
          S3ObjectVersion: versionIds[0],
        },
      },
      { simAws },
    );

    // Then that is the build it runs.
    assertIdentical(await answerOf(simAws, FunctionName), 1);

    // When it is updated without naming a version.
    await simAws
      .lambda()
      .updateFunctionCode(
        new UpdateFunctionCodeCommand({ FunctionName, ...location }),
      );
    await simAws.backgroundTasksComplete();

    // Then it runs the latest.
    assertIdentical(await answerOf(simAws, FunctionName), 2);

    // And an update naming the first rolls it back.
    await simAws.lambda().updateFunctionCode(
      new UpdateFunctionCodeCommand({
        FunctionName,
        ...location,
        S3ObjectVersion: versionIds[0],
      }),
    );
    assertIdentical(await answerOf(simAws, FunctionName), 1);
  });

  it("deploys the version a template names", async () => {
    // Given a build overwritten by a later one.
    const simAws = new SimAws();
    const { location, versionIds } = await overwrittenCode(simAws);
    const functionName = `fn-${faker.string.alphanumeric(12)}`;

    // When a template names the first.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: `stack-${faker.string.alphanumeric(8)}`,
      template: {
        Resources: {
          Orders: {
            Type: "AWS::Lambda::Function",
            Properties: {
              FunctionName: functionName,
              Role: "arn:aws:iam::111111111111:role/OrdersRole",
              Handler: "index.handler",
              Runtime: "nodejs22.x",
              Code: { ...location, S3ObjectVersion: versionIds[0] ?? "" },
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    // Then that is the build deployed.
    assertIdentical(await answerOf(simAws, functionName), 1);
  });

  it("refuses a version the object does not have", async () => {
    // Given a versioned build.
    const simAws = new SimAws();
    const { location } = await overwrittenCode(simAws);

    // When a request names a version that was never written.
    const error = await assertThrowsErrorAsync(
      async () =>
        await createdFunctionFactory.make(
          {
            Code: {
              ZipFile: undefined,
              ...location,
              S3ObjectVersion: faker.string.alphanumeric(32),
            },
          },
          { simAws },
        ),
    );

    // Then the code location is what is refused.
    assertInstanceOf(error, SimLambdaInvalidParameterValueException);
    assertStringIncludes(error.message, "NoSuchVersion");
  });
});
