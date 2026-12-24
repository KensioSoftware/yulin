import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimSecretsManagerTag } from "../../secret/sim-secrets-manager-secret-tags.js";

/**
 * Minimal structural sim Secrets Manager TagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/TagResourceCommand/
 */
export interface SimTagSecretCommand {
  readonly input: {
    readonly SecretId?: string | undefined;
    readonly Tags?: readonly SimSecretsManagerTag[] | undefined;
  };
}

/**
 * Minimal structural sim Secrets Manager UntagResource command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/UntagResourceCommand/
 */
export interface SimUntagSecretCommand {
  readonly input: {
    readonly SecretId?: string | undefined;
    readonly TagKeys?: readonly string[] | undefined;
  };
}

export interface SimTagSecretCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
