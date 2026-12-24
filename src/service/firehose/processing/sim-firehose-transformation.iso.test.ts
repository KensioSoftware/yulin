import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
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
  transformedTo,
  type TransformedRecord,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseTransformEvent } from "./sim-firehose-transform-event.types.js";

/**
 * Deliver every record in capitals.
 */
function shout(event: SimFirehoseTransformEvent): {
  records: TransformedRecord[];
} {
  return {
    records: event.records.map((record) =>
      transformedTo(record.recordId, recordText(record).toUpperCase()),
    ),
  };
}

describe("Transforming Firehose records with a Lambda function", () => {
  it("delivers what the function gave back", async () => {
    // Given a delivery stream whose function capitalises its records
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: shout,
    });

    // When two records are put and both buffers pass their interval
    await putLines(simAws, "one\n", "two\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then one Object holds both as the function wrote them
    const [key, ...others] = await deliveredObjectKeys(simAws, bucketName);
    assertArrayEmpty(others);
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, key),
      "ONE\nTWO\n",
    );
  });

  it("waits for the function's buffer and then for the Bucket's", async () => {
    // Given a delivery stream buffering a minute for each
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: shout,
    });
    await putLines(simAws, "one\n");

    // When time passes the first interval, and then the second
    await simAws.clock().advanceBy({ seconds: 90 });
    const early = await deliveredObjectKeys(simAws, bucketName);
    await simAws.clock().advanceBy({ seconds: 60 });

    // Then the Object is only there after both
    assertArrayEmpty(early);
    assertArrayLength(await deliveredObjectKeys(simAws, bucketName), 1);
  });

  it("invokes without waiting when the processor buffers for no time", async () => {
    // Given a processor with a buffer interval of zero
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: shout,
      parameters: { BufferIntervalInSeconds: "0" },
    });

    // When a record is put and the Bucket's own minute passes
    await putLines(simAws, "one\n");
    await simAws.backgroundTasksComplete();
    await simAws.clock().advanceBy({ seconds: 61 });

    // Then it is delivered
    assertArrayLength(await deliveredObjectKeys(simAws, bucketName), 1);
  });

  it("appends a delimiter to each transformed record", async () => {
    // Given a delimiter processor alongside the function
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: shout,
      processors: [
        {
          Type: "AppendDelimiterToRecord",
          Parameters: [
            { ParameterName: "Delimiter", ParameterValue: String.raw`\n` },
          ],
        },
      ],
    });

    // When records with no newline of their own are delivered
    await putLines(simAws, "one", "two");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then each is a line
    const [key] = await deliveredObjectKeys(simAws, bucketName);
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, key),
      "ONE\nTWO\n",
    );
  });
});
