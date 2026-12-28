import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim Kinesis SplitShard command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/SplitShardCommand/
 */
export interface SimSplitShardCommand {
  readonly input: SimSplitShardCommandInput;
}

export interface SimSplitShardCommandInput {
  readonly StreamName?: string | undefined;
  readonly StreamARN?: string | undefined;
  readonly ShardToSplit?: string | undefined;
  readonly NewStartingHashKey?: string | undefined;
}

export interface SimSplitShardCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Kinesis MergeShards command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/MergeShardsCommand/
 */
export interface SimMergeShardsCommand {
  readonly input: SimMergeShardsCommandInput;
}

export interface SimMergeShardsCommandInput {
  readonly StreamName?: string | undefined;
  readonly StreamARN?: string | undefined;
  readonly ShardToMerge?: string | undefined;
  readonly AdjacentShardToMerge?: string | undefined;
}

export interface SimMergeShardsCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Kinesis UpdateShardCount command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/UpdateShardCountCommand/
 */
export interface SimUpdateShardCountCommand {
  readonly input: SimUpdateShardCountCommandInput;
}

export interface SimUpdateShardCountCommandInput {
  readonly StreamName?: string | undefined;
  readonly StreamARN?: string | undefined;
  readonly TargetShardCount?: number | undefined;
  readonly ScalingType?: string | undefined;
}

export interface SimUpdateShardCountCommandOutput {
  readonly StreamName: string;
  readonly StreamARN: string;
  readonly CurrentShardCount: number;
  readonly TargetShardCount: number;
  readonly $metadata: SimResponseMetadata;
}
