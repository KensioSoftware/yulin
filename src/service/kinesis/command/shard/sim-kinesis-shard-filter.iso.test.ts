import { IncreaseStreamRetentionPeriodCommand } from "@aws-sdk/client-kinesis";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  listedShardIds,
  shardIdOf,
  splitOrders,
} from "../../../../../test/kinesis/kinesis-shards.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

const createdAt = new Date("2026-09-01T09:00:00.000Z");
const beforeSplit = new Date("2026-09-01T09:30:00.000Z");
const afterSplit = new Date("2026-09-01T10:30:00.000Z");

/**
 * A stream created at nine whose one shard was split at ten, seen at eleven.
 */
async function simAwsWithSplitShard(): Promise<SimAws> {
  const simAws = new SimAws({ clock: new SimFixedClock(createdAt) });
  await simKinesisStreamFactory.make({}, simAws);
  await simAws.clock().advanceBy({ hours: 1 });
  await splitOrders(simAws);
  await simAws.clock().advanceBy({ hours: 1 });

  return simAws;
}

describe("Filtering the shards simulated Kinesis lists", () => {
  it.each([
    { filter: { Type: "FROM_TRIM_HORIZON" }, shards: [0, 1, 2] },
    { filter: { Type: "AT_TRIM_HORIZON" }, shards: [0] },
    { filter: { Type: "AT_LATEST" }, shards: [1, 2] },
    {
      filter: { Type: "AFTER_SHARD_ID", ShardId: shardIdOf(1) },
      shards: [2],
    },
    { filter: { Type: "AT_TIMESTAMP", Timestamp: beforeSplit }, shards: [0] },
    { filter: { Type: "AT_TIMESTAMP", Timestamp: afterSplit }, shards: [1, 2] },
    { filter: { Type: "AT_TIMESTAMP", Timestamp: new Date(0) }, shards: [0] },
    {
      filter: { Type: "FROM_TIMESTAMP", Timestamp: beforeSplit },
      shards: [0, 1, 2],
    },
    {
      filter: { Type: "FROM_TIMESTAMP", Timestamp: afterSplit },
      shards: [1, 2],
    },
  ] as const)(
    "answers $filter.Type with shards $shards",
    async ({ filter, shards }) => {
      // Given a stream whose one shard was split an hour after it was created.
      const simAws = await simAwsWithSplitShard();

      // When its shards are listed through the filter.
      const listed = await listedShardIds(simAws, filter);

      // Then only the shards the filter is about come back.
      assertIdentical(
        listed.join(","),
        shards.map((ordinal) => shardIdOf(ordinal)).join(","),
      );
    },
  );

  it.each([
    { filter: { Type: "AFTER_SHARD_ID" }, missing: "ShardId" },
    { filter: { Type: "AT_TIMESTAMP" }, missing: "Timestamp" },
    {
      filter: { Type: "FROM_TIMESTAMP", Timestamp: new Date(NaN) },
      missing: "Timestamp",
    },
    { filter: { Type: "NEWEST" }, missing: "ShardFilter.Type" },
    { filter: {}, missing: "ShardFilter.Type" },
  ])("refuses the filter $filter", async ({ filter, missing }) => {
    // Given a stream.
    const simAws = await simAwsWithSplitShard();

    // When its shards are listed through a filter missing something it needs.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .kinesis()
        .listShards({ input: { StreamName: "orders", ShardFilter: filter } }),
    );

    // Then the filter is refused for what it is missing.
    assertInstanceOf(error, SimKinesisInvalidArgumentException);
    assertStringIncludes(error.message, missing);
  });

  it.each([
    { filter: undefined },
    { filter: { Type: "AT_TRIM_HORIZON" } },
  ] as const)(
    "keeps an expired shard out of $filter after retention goes up",
    async ({ filter }) => {
      // Given a split shard that expired without anything reading the stream.
      const simAws = await simAwsWithSplitShard();
      await simAws.clock().advanceBy({ hours: 24 });

      // When the stream is told to keep its records for longer.
      await simAws.kinesis().increaseStreamRetentionPeriod(
        new IncreaseStreamRetentionPeriodCommand({
          StreamName: "orders",
          RetentionPeriodHours: 48,
        }),
      );
      const listed = await listedShardIds(simAws, filter);

      // Then the listing starts from the shard's children.
      assertIdentical(listed.join(","), [1, 2].map(shardIdOf).join(","));
    },
  );
});
