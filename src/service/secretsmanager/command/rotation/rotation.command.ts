import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimSecretsManagerRotationRulesInput } from "../../rotation/sim-secrets-manager-rotation-rules.js";

/**
 * Minimal structural sim Secrets Manager RotateSecret command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/RotateSecretCommand/
 */
export interface SimRotateSecretCommand {
  readonly input: SimRotateSecretCommandInput;
}

export interface SimRotateSecretCommandInput {
  readonly SecretId?: string | undefined;
  readonly ClientRequestToken?: string | undefined;
  readonly RotationLambdaARN?: string | undefined;
  readonly RotationRules?: SimSecretsManagerRotationRulesInput | undefined;
  readonly RotateImmediately?: boolean | undefined;
}

/**
 * Minimal structural sim Secrets Manager CancelRotateSecret command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/CancelRotateSecretCommand/
 */
export interface SimCancelRotateSecretCommand {
  readonly input: { readonly SecretId?: string | undefined };
}

export interface SimRotateSecretCommandOutput {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly VersionId?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
