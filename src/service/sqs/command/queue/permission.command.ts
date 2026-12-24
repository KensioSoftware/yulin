import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim SQS AddPermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/AddPermissionCommand/
 */
export interface SimSqsAddPermissionCommand {
  readonly input: SimSqsAddPermissionCommandInput;
}

export interface SimSqsAddPermissionCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly Label?: string | undefined;
  readonly AWSAccountIds?: readonly string[] | undefined;
  readonly Actions?: readonly string[] | undefined;
}

export interface SimSqsAddPermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SQS RemovePermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/RemovePermissionCommand/
 */
export interface SimSqsRemovePermissionCommand {
  readonly input: SimSqsRemovePermissionCommandInput;
}

export interface SimSqsRemovePermissionCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly Label?: string | undefined;
}

export interface SimSqsRemovePermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
