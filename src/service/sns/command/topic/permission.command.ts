import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim SNS AddPermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sns/command/AddPermissionCommand/
 */
export interface SimSnsAddPermissionCommand {
  readonly input: SimSnsAddPermissionCommandInput;
}

export interface SimSnsAddPermissionCommandInput {
  readonly TopicArn?: string | undefined;
  readonly Label?: string | undefined;
  readonly AWSAccountId?: readonly string[] | undefined;
  readonly ActionName?: readonly string[] | undefined;
}

export interface SimSnsAddPermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SNS RemovePermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sns/command/RemovePermissionCommand/
 */
export interface SimSnsRemovePermissionCommand {
  readonly input: SimSnsRemovePermissionCommandInput;
}

export interface SimSnsRemovePermissionCommandInput {
  readonly TopicArn?: string | undefined;
  readonly Label?: string | undefined;
}

export interface SimSnsRemovePermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
