import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim CloudWatch Logs TagLogGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/TagLogGroupCommand/
 */
export interface SimTagLogGroupCommand {
  readonly input: SimTagLogGroupCommandInput;
}

export interface SimTagLogGroupCommandInput {
  readonly logGroupName?: string | undefined;
  readonly tags?: Readonly<Record<string, string>> | undefined;
}

export interface SimTagLogGroupCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudWatch Logs UntagLogGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/UntagLogGroupCommand/
 */
export interface SimUntagLogGroupCommand {
  readonly input: SimUntagLogGroupCommandInput;
}

export interface SimUntagLogGroupCommandInput {
  readonly logGroupName?: string | undefined;

  /** The tag keys to take off. */
  readonly tags?: readonly string[] | undefined;
}

export interface SimUntagLogGroupCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudWatch Logs ListTagsLogGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/ListTagsLogGroupCommand/
 */
export interface SimListTagsLogGroupCommand {
  readonly input: SimListTagsLogGroupCommandInput;
}

export interface SimListTagsLogGroupCommandInput {
  readonly logGroupName?: string | undefined;
}

export interface SimListTagsLogGroupCommandOutput {
  readonly tags: Readonly<Record<string, string>>;
  readonly $metadata: SimResponseMetadata;
}
