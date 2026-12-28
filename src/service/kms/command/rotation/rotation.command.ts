import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimKmsRotationType } from "../../key/rotation/sim-kms-key-material-version.js";
import type { SimKmsPageInput } from "../sim-kms-page.js";

/**
 * Minimal structural sim KMS EnableKeyRotation command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/EnableKeyRotationCommand/
 */
export interface SimEnableKeyRotationCommand {
  readonly input: SimEnableKeyRotationCommandInput;
}

export interface SimEnableKeyRotationCommandInput {
  readonly KeyId?: string | undefined;
  readonly RotationPeriodInDays?: number | undefined;
}

export interface SimEnableKeyRotationCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS DisableKeyRotation command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/DisableKeyRotationCommand/
 */
export interface SimDisableKeyRotationCommand {
  readonly input: SimDisableKeyRotationCommandInput;
}

export interface SimDisableKeyRotationCommandInput {
  readonly KeyId?: string | undefined;
}

export interface SimDisableKeyRotationCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS GetKeyRotationStatus command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/GetKeyRotationStatusCommand/
 */
export interface SimGetKeyRotationStatusCommand {
  readonly input: SimGetKeyRotationStatusCommandInput;
}

export interface SimGetKeyRotationStatusCommandInput {
  readonly KeyId?: string | undefined;
}

export interface SimGetKeyRotationStatusCommandOutput {
  readonly KeyId: string;
  readonly KeyRotationEnabled: boolean;
  readonly NextRotationDate?: Date | undefined;
  readonly RotationPeriodInDays?: number | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS RotateKeyOnDemand command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/RotateKeyOnDemandCommand/
 */
export interface SimRotateKeyOnDemandCommand {
  readonly input: SimRotateKeyOnDemandCommandInput;
}

export interface SimRotateKeyOnDemandCommandInput {
  readonly KeyId?: string | undefined;
}

export interface SimRotateKeyOnDemandCommandOutput {
  readonly KeyId: string;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS ListKeyRotations command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/ListKeyRotationsCommand/
 */
export interface SimListKeyRotationsCommand {
  readonly input: SimListKeyRotationsCommandInput;
}

export interface SimListKeyRotationsCommandInput extends SimKmsPageInput {
  readonly KeyId?: string | undefined;

  /**
   * `ALL_KEY_MATERIAL` adds the material the key was created with.
   */
  readonly IncludeKeyMaterial?: string | undefined;
}

export interface SimKmsRotationsListEntry {
  readonly KeyId: string;
  readonly KeyMaterialId: string;
  readonly KeyMaterialState: "CURRENT" | "NON_CURRENT";
  readonly RotationDate?: Date | undefined;
  readonly RotationType?: SimKmsRotationType | undefined;
}

export interface SimListKeyRotationsCommandOutput {
  readonly Rotations: SimKmsRotationsListEntry[];
  readonly Truncated: boolean;
  readonly NextMarker?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
