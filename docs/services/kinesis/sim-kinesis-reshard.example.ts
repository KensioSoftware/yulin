/**
 * Splitting a shard, then following it to its children.
 */

import {
  CreateStreamCommand,
  GetRecordsCommand,
  GetShardIteratorCommand,
  ListShardsCommand,
  PutRecordCommand,
  SplitShardCommand,
} from "@aws-sdk/client-kinesis";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kinesis = simAws.kinesis();

await kinesis.createStream(
  new CreateStreamCommand({ StreamName: "orders", ShardCount: 1 }),
);
await kinesis.putRecord(
  new PutRecordCommand({
    StreamName: "orders",
    PartitionKey: "customer-1",
    Data: new TextEncoder().encode("order-1"),
  }),
);

// Split the shard halfway through the hash key space.
await kinesis.splitShard(
  new SplitShardCommand({
    StreamName: "orders",
    ShardToSplit: "shardId-000000000000",
    NewStartingHashKey: (2n ** 127n).toString(),
  }),
);

const { ShardIterator } = await kinesis.getShardIterator(
  new GetShardIteratorCommand({
    StreamName: "orders",
    ShardId: "shardId-000000000000",
    ShardIteratorType: "TRIM_HORIZON",
  }),
);
const read = await kinesis.getRecords(new GetRecordsCommand({ ShardIterator }));

// 1 undefined
console.log(read.Records.length, read.NextShardIterator);

// [ 'shardId-000000000001', 'shardId-000000000002' ]
console.log(read.ChildShards?.map((shard) => shard.ShardId));

const open = await kinesis.listShards(
  new ListShardsCommand({
    StreamName: "orders",
    ShardFilter: { Type: "AT_LATEST" },
  }),
);

// 2
console.log(open.Shards.length);
