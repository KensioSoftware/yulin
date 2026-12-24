import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

interface SimSecretsManagerPolicyInput {
  readonly SecretId?: string | undefined;
  readonly ResourcePolicy?: string | undefined;
}

/**
 * Minimal structural sim Secrets Manager PutResourcePolicy command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/PutResourcePolicyCommand/
 */
export interface SimPutSecretPolicyCommand {
  readonly input: SimSecretsManagerPolicyInput & {
    readonly BlockPublicPolicy?: boolean | undefined;
  };
}

/**
 * Minimal structural sim Secrets Manager GetResourcePolicy and
 * DeleteResourcePolicy commands.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/GetResourcePolicyCommand/
 */
export interface SimSecretPolicyCommand {
  readonly input: { readonly SecretId?: string | undefined };
}

export interface SimSecretPolicyCommandOutput {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

export interface SimGetSecretPolicyCommandOutput extends SimSecretPolicyCommandOutput {
  readonly ResourcePolicy?: string | undefined;
}

/**
 * Minimal structural sim Secrets Manager ValidateResourcePolicy command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/ValidateResourcePolicyCommand/
 */
export interface SimValidateSecretPolicyCommand {
  readonly input: SimSecretsManagerPolicyInput;
}

export interface SimSecretsManagerPolicyValidationError {
  readonly CheckName?: string | undefined;
  readonly ErrorMessage?: string | undefined;
}

export interface SimValidateSecretPolicyCommandOutput {
  readonly PolicyValidationPassed?: boolean | undefined;
  readonly ValidationErrors?:
    | readonly SimSecretsManagerPolicyValidationError[]
    | undefined;
  readonly $metadata: SimResponseMetadata;
}
