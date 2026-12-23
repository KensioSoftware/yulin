import { PutFunctionConcurrencyCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertStringIncludes,
  assertTrue,
} from "@kensio/smartass";
import { describe, it, vi } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import {
  type FirehoseTransformHandler,
  makeFirehoseTransform,
  putLines,
  transformFunctionArn,
  transformFunctionName,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";

interface FailedLine {
  readonly attemptsMade: number;
  readonly errorCode: string;
  readonly errorMessage: string;
}

/**
 * The lines delivered under the error prefix.
 */
async function failedLines(
  simAws: SimAws,
  bucketName: string,
): Promise<FailedLine[]> {
  const keys = await deliveredObjectKeys(simAws, bucketName);
  const key = keys.find((name) => name.includes("processing-failed"));
  const body = await deliveredObjectBody(simAws, bucketName, key);

  return body
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as FailedLine);
}

/**
 * Put two records through a function and hand back what failed.
 */
async function failuresOf(
  handler: FirehoseTransformHandler,
): Promise<{ simAws: SimAws; failed: FailedLine[] }> {
  const simAws = new SimAws();
  const { bucketName } = await makeFirehoseTransform(simAws, { handler });

  await putLines(simAws, "one\n", "two\n");
  await simAws.clock().advanceBy({ minutes: 3 });

  return { simAws, failed: await failedLines(simAws, bucketName) };
}

describe("Firehose records a transformation could not process", () => {
  it("tries a function that throws again, then gives the batch up", async () => {
    // Given a function that throws every time
    using warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // When a batch goes through it
    const { simAws, failed } = await failuresOf(() => {
      throw new Error("no such order");
    });

    // Then every record is delivered as failed, after three retries
    assertArrayLength(failed, 2);
    assertIdentical(failed[0].errorCode, "Lambda.FunctionError");
    assertIdentical(failed[0].attemptsMade, 4);

    // And the failure is kept for a test to read, with what was thrown
    const [failure, ...others] = simAws.firehose().getTransformationFailures();
    assertArrayEmpty(others);
    assertIdentical(failure?.recordCount, 2);
    assertIdentical(failure.functionArn, transformFunctionArn(simAws));
    assertStringIncludes(failure.reason, "no such order");
    assertStringIncludes(String(warn.mock.calls[0]?.[0]), "no such order");
  });

  it("delivers the batch when a retry succeeds", async () => {
    // Given a function that throws the first time only
    const simAws = new SimAws();
    let attempts = 0;
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => {
        attempts += 1;

        if (attempts === 1) {
          throw new Error("cold start");
        }

        return {
          records: records.map(({ recordId, data }) => ({
            recordId,
            result: "Ok",
            data,
          })),
        };
      },
    });

    // When a batch goes through it
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the record is delivered as if nothing had happened
    const [key] = await deliveredObjectKeys(simAws, bucketName);
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, key),
      "one\n",
    );
    assertArrayEmpty(simAws.firehose().getTransformationFailures());
  });

  it("invokes once when the processor allows no retries", async () => {
    // Given a processor with NumberOfRetries of zero and a function that throws
    using _warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: () => {
        throw new Error("no such order");
      },
      parameters: { NumberOfRetries: "0" },
    });

    // When a record goes through it
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then one attempt was made
    const [failed] = await failedLines(simAws, bucketName);
    assertIdentical(failed?.attemptsMade, 1);
  });

  it("reports a delivery Role that may not invoke the function", async () => {
    // Given a delivery Role with no lambda:InvokeFunction
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: () => undefined,
      mayInvoke: false,
    });

    // When a record needs transforming
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the record says access was denied, and the failure says it was IAM
    const [failed] = await failedLines(simAws, bucketName);
    const [failure] = simAws.firehose().getTransformationFailures();
    assertIdentical(failed?.errorCode, "Lambda.InvokeAccessDenied");
    assertTrue(failure?.wasRefused);
    assertStringIncludes(failure.roleArn, "OrderArchiveDeliveryRole");
  });

  it("reports a function that is not there", async () => {
    // Given a delivery stream whose function has been deleted
    using _warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: () => undefined,
    });
    await simAws
      .lambda()
      .deleteFunction({ input: { FunctionName: transformFunctionName } });

    // When a record needs transforming
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the record says so
    const [failed] = await failedLines(simAws, bucketName);
    assertIdentical(failed?.errorCode, "Lambda.ResourceNotFound");
  });

  it("reports a function with no concurrency left", async () => {
    // Given a function reserved no concurrency
    using _warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: () => undefined,
    });
    await simAws.lambda().putFunctionConcurrency(
      new PutFunctionConcurrencyCommand({
        FunctionName: transformFunctionName,
        ReservedConcurrentExecutions: 0,
      }),
    );

    // When a record needs transforming
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the record says the limit was reached
    const [failed] = await failedLines(simAws, bucketName);
    assertIdentical(failed?.errorCode, "Lambda.InvokeLimitExceeded");
  });

  it("fails the batch when the function answers with no records", async () => {
    // Given a function that returns nothing Firehose can read
    using _warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // When a batch goes through it
    const { failed } = await failuresOf(() => "done");

    // Then every record failed on the one attempt
    assertArrayLength(failed, 2);
    assertIdentical(failed[0].errorCode, "Lambda.JsonProcessingException");
    assertIdentical(failed[0].attemptsMade, 1);
  });

  it("fails the batch when a record id comes back twice", async () => {
    // Given a function that answers for its first record twice
    using _warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // When a batch goes through it
    const { failed } = await failuresOf(({ records }) => ({
      records: records.map(({ data }) => ({
        recordId: records[0]?.recordId,
        result: "Ok",
        data,
      })),
    }));

    // Then every record failed
    assertArrayLength(failed, 2);
    assertIdentical(failed[0].errorCode, "Lambda.DuplicatedRecordId");
  });

  it("fails only the records the function left out or got wrong", async () => {
    // Given a function that answers for its first record without any data, and
    // does not answer for its second

    // When a batch goes through it
    const { simAws, failed } = await failuresOf(({ records }) => ({
      records: [{ recordId: records[0]?.recordId, result: "Ok" }],
    }));

    // Then each failed for its own reason, and the batch is not a failure
    assertIdentical(failed[0]?.errorCode, "Lambda.JsonProcessingException");
    assertIdentical(failed[1]?.errorCode, "Lambda.MissingRecordId");
    assertArrayEmpty(simAws.firehose().getTransformationFailures());
  });
});
