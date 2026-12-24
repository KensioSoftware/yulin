/**
 * The steps a Kinesis resharding test repeats: putting a record at a chosen
 * place in the hash key space, resharding, and reading a shard to where it
 * ends.
 */

import {
  GetRecordsCommand,
  GetShardIteratorCommand,
  ListShardsCommand,
  MergeShardsCommand,
  PutRecordCommand,
  SplitShardCommand,
  UpdateShardCountCommand,
} from "@aws-sdk/client-kinesis";
import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type {
  SimGetRecordsCommandOutput,
  SimUpdateShardCountCommandOutput,
} from "../../src/service/kinesis/command/sim-kinesis-command.types.js";

/**
 * The hash key halfway through the 128 bit space, where the upper half starts.
 */
export const middleHashKey = (2n ** 127n).toString();

/**
 * The identifier Kinesis gives the shard opened at an ordinal.
 */
export function shardIdOf(ordinal: number): string {
  return `shardId-${ordinal.toString().padStart(12, "0")}`;
}

/**
 * Put one record onto the `orders` stream, at a hash key.
 */
export async function putOrderAt(
  simAws: SimAws,
  id: string,
  hashKey: string,
): Promise<string> {
  const put = await simAws.kinesis().putRecord(
    new PutRecordCommand({
      StreamName: "orders",
      PartitionKey: id,
      ExplicitHashKey: hashKey,
      Data: new TextEncoder().encode(id),
    }),
  );

  return put.ShardId;
}

/**
 * Split a shard of the `orders` stream, halfway through the hash key space
 * unless a test says where.
 */
export async function splitOrders(
  simAws: SimAws,
  shardId: string = shardIdOf(0),
  hashKey: string = middleHashKey,
): Promise<void> {
  await simAws.kinesis().splitShard(
    new SplitShardCommand({
      StreamName: "orders",
      ShardToSplit: shardId,
      NewStartingHashKey: hashKey,
    }),
  );
}

/**
 * Merge two shards of the `orders` stream.
 */
export async function mergeOrders(
  simAws: SimAws,
  shardId: string,
  adjacentShardId: string,
): Promise<void> {
  await simAws.kinesis().mergeShards(
    new MergeShardsCommand({
      StreamName: "orders",
      ShardToMerge: shardId,
      AdjacentShardToMerge: adjacentShardId,
    }),
  );
}

/**
 * Scale the `orders` stream to a number of shards.
 */
export async function scaleOrders(
  simAws: SimAws,
  target: number | undefined,
): Promise<SimUpdateShardCountCommandOutput> {
  return await simAws.kinesis().updateShardCount(
    new UpdateShardCountCommand({
      StreamName: "orders",
      TargetShardCount: target,
      ScalingType: "UNIFORM_SCALING",
    }),
  );
}

/**
 * The identifiers ListShards reports for the `orders` stream, with a filter
 * where a test gives one.
 */
export async function listedShardIds(
  simAws: SimAws,
  filter?: ListShardsCommand["input"]["ShardFilter"],
): Promise<readonly string[]> {
  const listed = await simAws
    .kinesis()
    .listShards(
      new ListShardsCommand({ StreamName: "orders", ShardFilter: filter }),
    );

  return listed.Shards.map((shard) => shard.ShardId);
}

/**
 * An iterator at the oldest record of a shard of the `orders` stream.
 */
export async function oldestIterator(
  simAws: SimAws,
  shardId: string = shardIdOf(0),
): Promise<string> {
  const { ShardIterator } = await simAws.kinesis().getShardIterator(
    new GetShardIteratorCommand({
      StreamName: "orders",
      ShardId: shardId,
      ShardIteratorType: "TRIM_HORIZON",
    }),
  );

  return ShardIterator;
}

/**
 * Read a shard of the `orders` stream from its oldest record.
 */
export async function readShard(
  simAws: SimAws,
  shardId: string,
  limit?: number,
): Promise<SimGetRecordsCommandOutput> {
  return await simAws.kinesis().getRecords(
    new GetRecordsCommand({
      ShardIterator: await oldestIterator(simAws, shardId),
      Limit: limit,
    }),
  );
}

/**
 * What the records of a read hold, in the order they were read.
 */
export function orderIdsIn(read: SimGetRecordsCommandOutput): string {
  return read.Records.map((record) =>
    new TextDecoder().decode(record.Data),
  ).join(",");
}
