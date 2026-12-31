import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural WAFv2 Tag.
 */
export interface SimWafTagInput {
  readonly Key?: string | undefined;
  readonly Value?: string | undefined;
}

/**
 * Minimal structural sim WAFv2 ListTagsForResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/ListTagsForResourceCommand/
 */
export interface SimWafListTagsForResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly Limit?: number | undefined;
    readonly NextMarker?: string | undefined;
  };
}

export interface SimWafListTagsForResourceCommandOutput {
  readonly TagInfoForResource?:
    | {
        readonly ResourceARN: string;
        readonly TagList: readonly {
          readonly Key: string;
          readonly Value: string;
        }[];
      }
    | undefined;
  readonly NextMarker?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 TagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/TagResourceCommand/
 */
export interface SimWafTagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly Tags?: readonly SimWafTagInput[] | undefined;
  };
}

export interface SimWafTagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 UntagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/UntagResourceCommand/
 */
export interface SimWafUntagResourceCommand {
  readonly input: {
    readonly ResourceARN?: string | undefined;
    readonly TagKeys?: readonly string[] | undefined;
  };
}

export interface SimWafUntagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
