import { assertArrayLength, assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import { makeFirehoseKinesisSource } from "../../../../test/firehose/firehose-kinesis-source-fixture.js";
import {
  mergeOrders,
  middleHashKey,
  putOrderAt,
  shardIdOf,
  splitOrders,
} from "../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../aws/sim-aws.js";

/**
 * What the one Object in a Bucket holds.
 */
async function onlyObject(simAws: SimAws, bucketName: string): Promise<string> {
  const keys = await deliveredObjectKeys(simAws, bucketName);
  assertArrayLength(keys, 1);

  return await deliveredObjectBody(simAws, bucketName, keys[0]);
}

describe("A delivery stream reading a resharded Kinesis stream", () => {
  it("follows a split shard to its children", async () => {
    // Given a delivery stream reading a stream with one shard.
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseKinesisSource(simAws);
    await putOrderAt(simAws, "[1]", "0");

    // When the shard is split and a record put on each child.
    await splitOrders(simAws);
    await putOrderAt(simAws, "[2]", "0");
    await putOrderAt(simAws, "[3]", middleHashKey);
    await simAws.clock().advanceBy({ minutes: 10 });

    // Then all three records are delivered, the parent's first.
    assertIdentical(await onlyObject(simAws, bucketName), "[1][2][3]");
  });

  it("starts a merged shard once both its parents are read", async () => {
    // Given a delivery stream reading a stream with two shards.
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseKinesisSource(simAws, {
      shardCount: 2,
    });

    // When a record is put on each, the shards merged, and another put.
    await putOrderAt(simAws, "[1]", "0");
    await putOrderAt(simAws, "[2]", middleHashKey);
    await mergeOrders(simAws, shardIdOf(0), shardIdOf(1));
    await putOrderAt(simAws, "[3]", "0");
    await simAws.clock().advanceBy({ minutes: 10 });

    // Then the merged shard's record is delivered once, after both parents'.
    assertIdentical(await onlyObject(simAws, bucketName), "[1][2][3]");
  });

  it("reads on after more than five minutes with no records", async () => {
    // Given a delivery stream that has had nothing to read for hours.
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseKinesisSource(simAws);
    await simAws.clock().advanceBy({ hours: 3 });

    // When a record is put onto its stream.
    await putOrderAt(simAws, "[1]", "0");
    await simAws.clock().advanceBy({ minutes: 10 });

    // Then the place it held has not expired.
    assertIdentical(await onlyObject(simAws, bucketName), "[1]");
  });
});
