import {
  DescribeStreamCommand,
  DescribeStreamSummaryCommand,
} from "@aws-sdk/client-kinesis";
import {
  assertArrayLength,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { scaleOrders } from "../../../../../test/kinesis/kinesis-shards.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("Scaling a simulated Kinesis stream", () => {
  it.each([
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 4, to: 2 },
    { from: 3, to: 2 },
    { from: 2, to: 2 },
  ])("scales $from shards to $to equal ones", async ({ from, to }) => {
    // Given a stream with some shards.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make(
      { shardCount: from },
      simAws,
    );

    // When it is scaled to another number of them.
    const scaled = await scaleOrders(simAws, to);

    // Then it answers with both counts, and the open shards divide the hash key
    // space equally between them with no gap.
    assertIdentical(scaled.CurrentShardCount, from);
    assertIdentical(scaled.TargetShardCount, to);
    assertIdentical(scaled.StreamARN, stream.arn);

    const { StreamDescriptionSummary } = await simAws
      .kinesis()
      .describeStreamSummary(
        new DescribeStreamSummaryCommand({ StreamName: "orders" }),
      );
    assertIdentical(StreamDescriptionSummary.OpenShardCount, to);

    const open = stream.openShards
      .map((shard) => shard.hashKeyRange)
      .toSorted((one, other) =>
        Number(one.startingHashKey - other.startingHashKey),
      );
    const slice = 2n ** 128n / BigInt(to);

    for (const [index, range] of open.entries()) {
      const next = open.at(index + 1)?.startingHashKey ?? 2n ** 128n;

      assertIdentical(range.startingHashKey, slice * BigInt(index));
      assertIdentical(range.endingHashKey, next - 1n);
    }
  });

  it("keeps the shards it closed", async () => {
    // Given a stream with one shard.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When it is scaled to two.
    await scaleOrders(simAws, 2);

    // Then the closed shard is still described beside the two open ones.
    const { StreamDescription } = await simAws
      .kinesis()
      .describeStream(new DescribeStreamCommand({ StreamName: "orders" }));
    assertArrayLength(StreamDescription.Shards, 3);
    assertUndefined(
      StreamDescription.Shards[1].SequenceNumberRange.EndingSequenceNumber,
    );
  });
});
