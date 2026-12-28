import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";
import { simKinesisShardOutput } from "../shard/sim-kinesis-shard-output.js";
import { SimKinesisPage } from "../sim-kinesis-page.js";
import type {
  SimDescribeStreamCommandInput,
  SimKinesisStreamDescription,
  SimKinesisStreamDescriptionSummary,
  SimKinesisStreamSummary,
} from "./stream.command.js";

/**
 * How many shards DescribeStream reports when a request asks for no limit.
 */
const defaultShardLimit = 100;

/**
 * One stream, as ListStreams reports it.
 */
export function streamSummary(
  stream: SimKinesisStream,
): SimKinesisStreamSummary {
  return {
    StreamName: stream.name,
    StreamARN: stream.arn,
    StreamStatus: stream.status,
    StreamModeDetails: { StreamMode: stream.mode },
    StreamCreationTimestamp: stream.createdAt,
  };
}

/**
 * One stream and a page of its shards, as DescribeStream reports them.
 */
export function streamDescription(
  stream: SimKinesisStream,
  input: SimDescribeStreamCommandInput,
): SimKinesisStreamDescription {
  const page = new SimKinesisPage(
    stream.shards,
    (shard) => shard.shardId,
    input.ExclusiveStartShardId,
    input.Limit ?? defaultShardLimit,
  );

  return {
    StreamName: stream.name,
    StreamARN: stream.arn,
    StreamStatus: stream.status,
    StreamModeDetails: { StreamMode: stream.mode },
    Shards: page.items.map((shard) => simKinesisShardOutput(shard)),
    HasMoreShards: page.hasMore,
    RetentionPeriodHours: stream.retentionHours,
    StreamCreationTimestamp: stream.createdAt,
    EnhancedMonitoring: [],
  };
}

/**
 * One stream without its shards, as DescribeStreamSummary reports it.
 *
 * The consumer count is zero because enhanced fan-out is unsimulated, so
 * nothing here registers a consumer against a stream.
 */
export function streamDescriptionSummary(
  stream: SimKinesisStream,
): SimKinesisStreamDescriptionSummary {
  return {
    StreamName: stream.name,
    StreamARN: stream.arn,
    StreamStatus: stream.status,
    StreamModeDetails: { StreamMode: stream.mode },
    RetentionPeriodHours: stream.retentionHours,
    StreamCreationTimestamp: stream.createdAt,
    EnhancedMonitoring: [],
    OpenShardCount: stream.openShards.length,
    ConsumerCount: 0,
  };
}
