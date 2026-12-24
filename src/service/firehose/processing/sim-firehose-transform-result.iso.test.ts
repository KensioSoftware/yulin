import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertObjectMatches,
  assertStringEndsWith,
  assertStringStartsWith,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
  recordText,
  transformFunctionArn,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";

describe("The result a Firehose transformation gives a record", () => {
  /**
   * A transformation giving one record a result of its own, and the others
   * `Ok`.
   */
  async function makeSorting(
    simAws: SimAws,
    text: string,
    result: string,
  ): Promise<string> {
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => ({
        records: records.map((record) => ({
          ...record,
          result: recordText(record) === text ? result : "Ok",
        })),
      }),
    });

    return bucketName;
  }

  it("leaves out what the function dropped", async () => {
    // Given a function that drops test orders
    const simAws = new SimAws();
    const bucketName = await makeSorting(simAws, "test\n", "Dropped");

    // When a test order goes in between two others
    await putLines(simAws, "one\n", "test\n", "two\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then only the others are delivered, and nothing is reported as failed
    const [key, ...others] = await deliveredObjectKeys(simAws, bucketName);
    assertArrayEmpty(others);
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, key),
      "one\ntwo\n",
    );
    assertArrayEmpty(simAws.firehose().getTransformationFailures());
  });

  it("delivers a record the function failed under the error prefix", async () => {
    // Given a function that cannot process one record
    const simAws = new SimAws();
    const bucketName = await makeSorting(simAws, "broken", "ProcessingFailed");

    // When it goes in alongside one the function can
    await putLines(simAws, "one\n", "broken");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then each lands under its own prefix
    const keys = await deliveredObjectKeys(simAws, bucketName);
    const failedKey = keys.find((key) => key.includes("processing-failed"));
    assertArrayLength(keys, 2);
    assertStringStartsWith(failedKey ?? "", "orders/processing-failed/");

    // And the failed one is a line of JSON holding the record as it arrived
    const line = await deliveredObjectBody(simAws, bucketName, failedKey);
    const failed: unknown = JSON.parse(line);
    assertStringEndsWith(line, "}\n");
    assertObjectMatches(failed, {
      attemptsMade: 1,
      errorCode: "Lambda.ProcessingFailedStatus",
      errorMessage: "ProcessingFailed status set for record",
      rawData: Buffer.from("broken").toString("base64"),
      lambdaARN: transformFunctionArn(simAws),
    });
  });
});
