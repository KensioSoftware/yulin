import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimKmsEncryptionContext } from "../../key/sim-kms-encryption-context.js";
import type { SimKmsUnsimulatedInput } from "../sim-kms-unsimulated-input.js";

/**
 * Minimal structural sim KMS Encrypt command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/EncryptCommand/
 */
export interface SimEncryptCommand {
  readonly input: SimEncryptCommandInput;
}

export interface SimEncryptCommandInput extends SimKmsUnsimulatedInput {
  readonly KeyId?: string | undefined;
  readonly Plaintext?: Uint8Array | undefined;
  readonly EncryptionContext?: SimKmsEncryptionContext | undefined;
  readonly EncryptionAlgorithm?: string | undefined;
}

export interface SimEncryptCommandOutput {
  readonly CiphertextBlob?: Uint8Array | undefined;
  readonly KeyId?: string | undefined;
  readonly EncryptionAlgorithm?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS Decrypt command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/DecryptCommand/
 */
export interface SimDecryptCommand {
  readonly input: SimDecryptCommandInput;
}

export interface SimDecryptCommandInput extends SimKmsUnsimulatedInput {
  readonly CiphertextBlob?: Uint8Array | undefined;

  /**
   * Optional for a symmetric key, because the ciphertext names the key that
   * produced it. Supplying it asks KMS to check that expectation, and the
   * request fails if the ciphertext came from a different key. Required for an
   * RSA key.
   */
  readonly KeyId?: string | undefined;

  readonly EncryptionContext?: SimKmsEncryptionContext | undefined;
  readonly EncryptionAlgorithm?: string | undefined;
}

export interface SimDecryptCommandOutput {
  readonly Plaintext?: Uint8Array | undefined;
  readonly KeyId?: string | undefined;
  readonly EncryptionAlgorithm?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS GenerateDataKey command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/GenerateDataKeyCommand/
 */
export interface SimGenerateDataKeyCommand {
  readonly input: SimGenerateDataKeyCommandInput;
}

export interface SimGenerateDataKeyCommandInput extends SimKmsUnsimulatedInput {
  readonly KeyId?: string | undefined;
  readonly KeySpec?: string | undefined;
  readonly NumberOfBytes?: number | undefined;
  readonly EncryptionContext?: SimKmsEncryptionContext | undefined;
}

export interface SimGenerateDataKeyCommandOutput {
  readonly CiphertextBlob?: Uint8Array | undefined;
  readonly Plaintext?: Uint8Array | undefined;
  readonly KeyId?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * What GenerateDataKeyWithoutPlaintext returns. Its input is the same as
 * GenerateDataKey's.
 */
export type SimGenerateDataKeyWithoutPlaintextCommandOutput = Omit<
  SimGenerateDataKeyCommandOutput,
  "Plaintext"
>;

/**
 * Minimal structural sim KMS ReEncrypt command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/ReEncryptCommand/
 */
export interface SimReEncryptCommand {
  readonly input: SimReEncryptCommandInput;
}

export interface SimReEncryptCommandInput extends SimKmsUnsimulatedInput {
  readonly CiphertextBlob?: Uint8Array | undefined;
  readonly SourceKeyId?: string | undefined;
  readonly SourceEncryptionContext?: SimKmsEncryptionContext | undefined;
  readonly SourceEncryptionAlgorithm?: string | undefined;
  readonly DestinationKeyId?: string | undefined;
  readonly DestinationEncryptionContext?: SimKmsEncryptionContext | undefined;
  readonly DestinationEncryptionAlgorithm?: string | undefined;
}

export interface SimReEncryptCommandOutput {
  readonly CiphertextBlob?: Uint8Array | undefined;

  /**
   * The key that was behind the source ciphertext.
   */
  readonly SourceKeyId?: string | undefined;

  /**
   * The key the new ciphertext is under.
   */
  readonly KeyId?: string | undefined;

  readonly SourceEncryptionAlgorithm?: string | undefined;
  readonly DestinationEncryptionAlgorithm?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim KMS GenerateRandom command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/kms/command/GenerateRandomCommand/
 */
export interface SimGenerateRandomCommand {
  readonly input: SimGenerateRandomCommandInput;
}

export interface SimGenerateRandomCommandInput extends SimKmsUnsimulatedInput {
  readonly NumberOfBytes?: number | undefined;
}

export interface SimGenerateRandomCommandOutput {
  readonly Plaintext?: Uint8Array | undefined;
  readonly $metadata: SimResponseMetadata;
}
