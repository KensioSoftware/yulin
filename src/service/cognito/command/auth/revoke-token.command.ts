import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * The RevokeToken inputs this simulation reads.
 *
 * `RevokeAssociatedSessions` is accepted and changes nothing. It ends an SSO
 * session on a pool with session tracking, which is not simulated, and AWS
 * documents that it has no effect without that.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cognito-identity-provider/command/RevokeTokenCommand/
 */
export interface SimRevokeTokenCommandInput {
  readonly Token?: string | undefined;
  readonly ClientId?: string | undefined;
  readonly ClientSecret?: string | undefined;
  readonly RevokeAssociatedSessions?: string | undefined;
}

/**
 * Minimal structural sim Cognito RevokeToken command.
 */
export interface SimRevokeTokenCommand {
  readonly input: SimRevokeTokenCommandInput;
}

export interface SimRevokeTokenCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
