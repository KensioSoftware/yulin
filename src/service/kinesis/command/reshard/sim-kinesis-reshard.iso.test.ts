import { DescribeStreamCommand } from "@aws-sdk/client-kinesis";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertStringNotEmpty,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  mergeOrders,
  middleHashKey,
  orderIdsIn,
  putOrderAt,
  readShard,
  shardIdOf,
  splitOrders,
} from "../../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("Resharding a simulated Kinesis stream", () => {
  it("splits a shard into two children covering its hash keys", async () => {
    // Given a stream with one shard.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When the shard is split halfway through the hash key space.
    await splitOrders(simAws);

    // Then DescribeStream reports the parent closed and each child naming it.
    const { StreamDescription } = await simAws
      .kinesis()
      .describeStream(new DescribeStreamCommand({ StreamName: "orders" }));
    const [parent, low, high] = StreamDescription.Shards;
    assertArrayLength(StreamDescription.Shards, 3);
    assertStringNotEmpty(parent?.SequenceNumberRange.EndingSequenceNumber);
    assertUndefined(parent.ParentShardId);

    assertObjectEquals(low?.HashKeyRange, {
      StartingHashKey: "0",
      EndingHashKey: (BigInt(middleHashKey) - 1n).toString(),
    });
    assertIdentical(low.ParentShardId, shardIdOf(0));
    assertUndefined(low.SequenceNumberRange.EndingSequenceNumber);

    assertObjectEquals(high?.HashKeyRange, {
      StartingHashKey: middleHashKey,
      EndingHashKey: parent.HashKeyRange.EndingHashKey,
    });
    assertIdentical(high.ParentShardId, shardIdOf(0));
    assertUndefined(high.AdjacentParentShardId);
  });

  it("puts records on the children once a shard is split", async () => {
    // Given a record put on a shard that was then split.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await putOrderAt(simAws, "order-1", "0");
    await splitOrders(simAws);

    // When a record is put at each end of the hash key space.
    const low = await putOrderAt(simAws, "order-2", "0");
    const high = await putOrderAt(simAws, "order-3", middleHashKey);

    // Then each lands on the child covering it, and the parent keeps the record
    // it had.
    assertIdentical(low, shardIdOf(1));
    assertIdentical(high, shardIdOf(2));

    const parent = await readShard(simAws, shardIdOf(0));
    assertIdentical(orderIdsIn(parent), "order-1");
  });

  it("merges two shards into one naming both as parents", async () => {
    // Given a stream with two shards.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);

    // When they are merged, naming the upper one first.
    await mergeOrders(simAws, shardIdOf(1), shardIdOf(0));

    // Then the merged shard covers the whole space, and the shard the request
    // merged is its parent.
    const { StreamDescription } = await simAws
      .kinesis()
      .describeStream(new DescribeStreamCommand({ StreamName: "orders" }));
    const merged = StreamDescription.Shards.at(-1);
    assertObjectEquals(merged?.HashKeyRange, {
      StartingHashKey: "0",
      EndingHashKey: (2n ** 128n - 1n).toString(),
    });
    assertIdentical(merged.ParentShardId, shardIdOf(1));
    assertIdentical(merged.AdjacentParentShardId, shardIdOf(0));
    assertIdentical(
      await putOrderAt(simAws, "order-1", middleHashKey),
      shardIdOf(2),
    );
  });

  it("ends a read of a closed shard with its child shards", async () => {
    // Given two records on a shard that was then split.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await putOrderAt(simAws, "order-1", "0");
    await putOrderAt(simAws, "order-2", "0");
    await splitOrders(simAws);

    // When the shard is read one record at a time, and then all at once.
    const first = await readShard(simAws, shardIdOf(0), 1);
    const whole = await readShard(simAws, shardIdOf(0));

    // Then the read that leaves a record behind carries an iterator, and the one
    // that takes the last record carries the children to read next.
    assertStringNotEmpty(first.NextShardIterator);
    assertUndefined(first.ChildShards);

    assertIdentical(orderIdsIn(whole), "order-1,order-2");
    assertUndefined(whole.NextShardIterator);
    assertObjectEquals(
      whole.ChildShards?.map(({ ShardId, ParentShards }) => ({
        ShardId,
        ParentShards,
      })),
      [
        { ShardId: shardIdOf(1), ParentShards: [shardIdOf(0)] },
        { ShardId: shardIdOf(2), ParentShards: [shardIdOf(0)] },
      ],
    );
    assertIdentical(
      whole.ChildShards[1]?.HashKeyRange.StartingHashKey,
      middleHashKey,
    );
  });

  it("ends a read of a closed shard that never held a record", async () => {
    // Given an empty shard that was split.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await splitOrders(simAws);

    // When it is read.
    const read = await readShard(simAws, shardIdOf(0));

    // Then there is nothing on it and nowhere further to read.
    assertArrayEmpty(read.Records);
    assertUndefined(read.NextShardIterator);
    assertArrayLength(read.ChildShards ?? [], 2);
  });
});
