import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import type {
  SimReEncryptCommand,
  SimReEncryptCommandOutput,
} from "./crypto.command.js";
import { SimKmsCiphertextKey } from "./sim-kms-ciphertext-key.js";
import { SimKmsEncryptionKey } from "./sim-kms-encryption-key.js";

/**
 * The ReEncrypt command, which decrypts a ciphertext and encrypts it again
 * without the plaintext leaving KMS.
 *
 * The two halves are authorized apart. The caller needs `kms:ReEncryptFrom` on
 * the key behind the source and `kms:ReEncryptTo` on the destination.
 */
export class SimKmsReEncrypt {
  private readonly source: SimKmsCiphertextKey;
  private readonly destination: SimKmsEncryptionKey;

  constructor(properties: SimKmsKeyAccessProperties) {
    const access = new SimKmsKeyAccess(properties);
    this.source = new SimKmsCiphertextKey(access);
    this.destination = new SimKmsEncryptionKey(access);
  }

  /**
   * Move a ciphertext to another key or encryption context.
   */
  handle(
    { input }: SimReEncryptCommand,
    options?: SimKmsRequestOptions,
  ): SimReEncryptCommandOutput {
    simKmsRefuseUnsimulated(input);

    const source = this.source.decrypt(
      {
        action: "kms:ReEncryptFrom",
        ciphertextBlob: input.CiphertextBlob,
        keyId: input.SourceKeyId,
        encryptionContext: input.SourceEncryptionContext,
        encryptionAlgorithm: input.SourceEncryptionAlgorithm,
      },
      options,
    );
    const destination = this.destination.encrypt(
      {
        action: "kms:ReEncryptTo",
        plaintext: source.plaintext,
        keyId: input.DestinationKeyId,
        encryptionContext: input.DestinationEncryptionContext,
        encryptionAlgorithm: input.DestinationEncryptionAlgorithm,
      },
      options,
    );

    return {
      $metadata: {},
      CiphertextBlob: destination.ciphertextBlob,
      SourceKeyId: source.key.arn,
      KeyId: destination.key.arn,
      SourceEncryptionAlgorithm: source.encryptionAlgorithm,
      DestinationEncryptionAlgorithm: destination.encryptionAlgorithm,
    };
  }
}
