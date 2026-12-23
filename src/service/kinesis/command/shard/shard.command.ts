import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimKinesisShardOutput } from "../stream/stream.command.js";

/**
 * Which shards ListShards reports.
 */
export interface SimKinesisShardFilter {
  readonly Type?: string | undefined;
  readonly ShardId?: string | undefined;
  readonly Timestamp?: Date | undefined;
}

/**
 * Minimal structural sim Kinesis ListShards command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/ListShardsCommand/
 */
export interface SimListShardsCommand {
  readonly input: SimListShardsCommandInput;
}

export interface SimListShardsCommandInput {
  readonly StreamName?: string | undefined;
  readonly StreamARN?: string | undefined;
  readonly StreamCreationTimestamp?: Date | undefined;
  readonly ExclusiveStartShardId?: string | undefined;
  readonly ShardFilter?: SimKinesisShardFilter | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimListShardsCommandOutput {
  readonly Shards: readonly SimKinesisShardOutput[];
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
