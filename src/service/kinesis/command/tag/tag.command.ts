import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * One tag, as the listing commands report it.
 */
export interface SimKinesisTagOutput {
  readonly Key: string;
  readonly Value: string;
}

/**
 * The answer every command that changes tags gives.
 */
export interface SimKinesisTagChangeOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Kinesis AddTagsToStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/AddTagsToStreamCommand/
 */
export interface SimAddTagsToStreamCommand {
  readonly input: {
    readonly StreamName?: string | undefined;
    readonly StreamARN?: string | undefined;
    readonly Tags?: Readonly<Record<string, string>> | undefined;
  };
}

/**
 * Minimal structural sim Kinesis RemoveTagsFromStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/RemoveTagsFromStreamCommand/
 */
export interface SimRemoveTagsFromStreamCommand {
  readonly input: {
    readonly StreamName?: string | undefined;
    readonly StreamARN?: string | undefined;
    readonly TagKeys?: readonly string[] | undefined;
  };
}

/**
 * Minimal structural sim Kinesis ListTagsForStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/ListTagsForStreamCommand/
 */
export interface SimListTagsForStreamCommand {
  readonly input: {
    readonly StreamName?: string | undefined;
    readonly StreamARN?: string | undefined;
    readonly ExclusiveStartTagKey?: string | undefined;
    readonly Limit?: number | undefined;
  };
}

export interface SimListTagsForStreamCommandOutput {
  readonly Tags: readonly SimKinesisTagOutput[];
  readonly HasMoreTags: boolean;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Kinesis TagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/TagResourceCommand/
 */
export interface SimKinesisTagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly Tags?: Readonly<Record<string, string>> | undefined;
  };
}

/**
 * Minimal structural sim Kinesis UntagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/UntagResourceCommand/
 */
export interface SimKinesisUntagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly TagKeys?: readonly string[] | undefined;
  };
}

/**
 * Minimal structural sim Kinesis ListTagsForResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kinesis/command/ListTagsForResourceCommand/
 */
export interface SimKinesisListTagsForResourceCommand {
  readonly input: { readonly ResourceARN?: string | undefined };
}

export interface SimKinesisListTagsForResourceCommandOutput {
  readonly Tags: readonly SimKinesisTagOutput[];
  readonly $metadata: SimResponseMetadata;
}
