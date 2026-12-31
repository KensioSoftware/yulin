import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimIamCreateTag } from "../../../iam/tag/sim-iam-tag-on-create.js";

/**
 * Minimal structural sim CloudWatch TagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch/command/TagResourceCommand/
 */
export interface SimCloudWatchTagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly Tags?: readonly SimIamCreateTag[] | undefined;
  };
}

export interface SimCloudWatchTagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudWatch UntagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch/command/UntagResourceCommand/
 */
export interface SimCloudWatchUntagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly TagKeys?: readonly string[] | undefined;
  };
}

export interface SimCloudWatchUntagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudWatch ListTagsForResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch/command/ListTagsForResourceCommand/
 */
export interface SimCloudWatchListTagsForResourceCommand {
  readonly input: { readonly ResourceARN?: string | undefined };
}

export interface SimCloudWatchListTagsForResourceCommandOutput {
  readonly Tags?:
    | readonly { readonly Key: string; readonly Value: string }[]
    | undefined;
  readonly $metadata: SimResponseMetadata;
}
