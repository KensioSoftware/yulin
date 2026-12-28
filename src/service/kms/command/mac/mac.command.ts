import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimKmsUnsimulatedInput } from "../sim-kms-unsimulated-input.js";

/**
 * Minimal structural sim KMS GenerateMac command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/GenerateMacCommand/
 */
export interface SimGenerateMacCommand {
  readonly input: SimGenerateMacCommandInput;
}

export interface SimGenerateMacCommandInput extends SimKmsUnsimulatedInput {
  readonly KeyId?: string | undefined;
  readonly Message?: Uint8Array | undefined;
  readonly MacAlgorithm?: string | undefined;
}

export interface SimGenerateMacCommandOutput {
  readonly KeyId?: string | undefined;
  readonly Mac?: Uint8Array | undefined;
  readonly MacAlgorithm?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS VerifyMac command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/VerifyMacCommand/
 */
export interface SimVerifyMacCommand {
  readonly input: SimVerifyMacCommandInput;
}

export interface SimVerifyMacCommandInput extends SimGenerateMacCommandInput {
  readonly Mac?: Uint8Array | undefined;
}

export interface SimVerifyMacCommandOutput {
  readonly KeyId?: string | undefined;
  readonly MacValid?: boolean | undefined;
  readonly MacAlgorithm?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
