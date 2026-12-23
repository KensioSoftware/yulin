import {
  assertArrayEquals,
  assertArrayLength,
  assertStringLength,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseRecord } from "../delivery/sim-firehose-record.js";
import { simFirehoseTransformBatches } from "./sim-firehose-transform-batches.js";

const kilobyte = 1024;
const megabyte = kilobyte * kilobyte;

describe("The batches a Firehose transformation function is invoked with", () => {
  it("sends records that arrived together in as many batches as they fill", async () => {
    // Given a function buffering a megabyte, that notes how much it was given
    const simAws = new SimAws();
    const batches: number[] = [];
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => {
        batches.push(records.length);

        return {
          records: records.map(({ recordId, data }) => ({
            recordId,
            result: "Ok",
            data,
          })),
        };
      },
      parameters: { BufferSizeInMBs: "1" },
    });

    // When over 6 MB arrives before the first batch goes
    const line = "x".repeat(900 * kilobyte);
    await Promise.all(
      ["a", "b", "c"].map(async (name) =>
        putLines(simAws, `${name}1${line}`, `${name}2${line}`, `${name}3`),
      ),
    );
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then each batch stopped once it held a megabyte, and all were delivered
    assertArrayEquals(batches, [2, 3, 3, 1]);
    const keys = await deliveredObjectKeys(simAws, bucketName);
    const bodies = await Promise.all(
      keys.map(async (key) => deliveredObjectBody(simAws, bucketName, key)),
    );
    assertStringLength(bodies.join(""), 6 * line.length + 9 * 2);
  });

  it("keeps a batch of small records under what Lambda accepts", () => {
    // Given more tiny records than one payload has room for
    const record: SimFirehoseRecord = {
      recordId: "1",
      data: new Uint8Array(1),
      arrivedAt: new Date(),
    };
    const records = Array.from({ length: 20_000 }, () => record);

    // When they are cut into batches of a size they do not reach
    const batches = simFirehoseTransformBatches(records, 3 * megabyte);

    // Then the first batch stops at the payload limit
    assertArrayEquals(
      batches.map(({ length }) => length > 0 && length < 12_288),
      [true, true],
    );
    assertArrayLength(batches.flat(), records.length);
  });
});
