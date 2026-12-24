import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * The one condition a PutPermission can set without a full policy.
 */
export interface SimEventBridgePermissionCondition {
  readonly Type?: string | undefined;
  readonly Key?: string | undefined;
  readonly Value?: string | undefined;
}

/**
 * Minimal structural sim EventBridge PutPermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/eventbridge/command/PutPermissionCommand/
 */
export interface SimPutPermissionCommand {
  readonly input: SimPutPermissionCommandInput;
}

export interface SimPutPermissionCommandInput {
  readonly EventBusName?: string | undefined;
  readonly Action?: string | undefined;
  readonly Principal?: string | undefined;
  readonly StatementId?: string | undefined;
  readonly Condition?: SimEventBridgePermissionCondition | undefined;
  readonly Policy?: string | undefined;
}

export interface SimPutPermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim EventBridge RemovePermission command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/eventbridge/command/RemovePermissionCommand/
 */
export interface SimRemovePermissionCommand {
  readonly input: SimRemovePermissionCommandInput;
}

export interface SimRemovePermissionCommandInput {
  readonly EventBusName?: string | undefined;
  readonly StatementId?: string | undefined;
  readonly RemoveAllPermissions?: boolean | undefined;
}

export interface SimRemovePermissionCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
