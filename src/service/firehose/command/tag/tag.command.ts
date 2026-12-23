import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimFirehoseTag } from "../stream/stream.command.js";

/**
 * Minimal structural sim Firehose TagDeliveryStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/firehose/command/TagDeliveryStreamCommand/
 */
export interface SimTagDeliveryStreamCommand {
  readonly input: SimTagDeliveryStreamCommandInput;
}

export interface SimTagDeliveryStreamCommandInput {
  readonly DeliveryStreamName?: string | undefined;
  readonly Tags?: readonly SimFirehoseTag[] | undefined;
}

export interface SimTagDeliveryStreamCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Firehose UntagDeliveryStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/firehose/command/UntagDeliveryStreamCommand/
 */
export interface SimUntagDeliveryStreamCommand {
  readonly input: SimUntagDeliveryStreamCommandInput;
}

export interface SimUntagDeliveryStreamCommandInput {
  readonly DeliveryStreamName?: string | undefined;
  readonly TagKeys?: readonly string[] | undefined;
}

export interface SimUntagDeliveryStreamCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Firehose ListTagsForDeliveryStream command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/firehose/command/ListTagsForDeliveryStreamCommand/
 */
export interface SimListTagsForDeliveryStreamCommand {
  readonly input: SimListTagsForDeliveryStreamCommandInput;
}

export interface SimListTagsForDeliveryStreamCommandInput {
  readonly DeliveryStreamName?: string | undefined;
  readonly ExclusiveStartTagKey?: string | undefined;
  readonly Limit?: number | undefined;
}

export interface SimListTagsForDeliveryStreamCommandOutput {
  readonly Tags: readonly { readonly Key: string; readonly Value: string }[];
  readonly HasMoreTags: boolean;
  readonly $metadata: SimResponseMetadata;
}
