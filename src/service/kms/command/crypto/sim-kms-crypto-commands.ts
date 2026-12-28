import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import { requireSimKmsBytes } from "../sim-kms-bytes.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import type {
  SimDecryptCommand,
  SimDecryptCommandOutput,
  SimEncryptCommand,
  SimEncryptCommandOutput,
} from "./crypto.command.js";
import { SimKmsCiphertextKey } from "./sim-kms-ciphertext-key.js";
import { SimKmsEncryptionKey } from "./sim-kms-encryption-key.js";

/**
 * The largest plaintext Encrypt accepts for a symmetric key.
 *
 * This limit is the whole reason envelope encryption exists, so enforcing it
 * is what makes a test that outgrows Encrypt fail here rather than in
 * production. An RSA key has a smaller limit of its own.
 */
const maxPlaintextBytes = 4096;

/**
 * The Encrypt and Decrypt commands of one simulated KMS scope.
 */
export class SimKmsCryptoCommands {
  private readonly encryptionKey: SimKmsEncryptionKey;
  private readonly ciphertextKey: SimKmsCiphertextKey;

  constructor(properties: SimKmsKeyAccessProperties) {
    const access = new SimKmsKeyAccess(properties);
    this.encryptionKey = new SimKmsEncryptionKey(access);
    this.ciphertextKey = new SimKmsCiphertextKey(access);
  }

  /**
   * Encrypt plaintext under a key.
   */
  encrypt(
    { input }: SimEncryptCommand,
    options?: SimKmsRequestOptions,
  ): SimEncryptCommandOutput {
    simKmsRefuseUnsimulated(input);

    const encryption = this.encryptionKey.encrypt(
      {
        action: "kms:Encrypt",
        plaintext: requireSimKmsBytes(
          "Plaintext",
          input.Plaintext,
          maxPlaintextBytes,
          "; encrypt a data key from GenerateDataKey instead",
        ),
        keyId: input.KeyId,
        encryptionContext: input.EncryptionContext,
        encryptionAlgorithm: input.EncryptionAlgorithm,
      },
      options,
    );

    return {
      $metadata: {},
      CiphertextBlob: encryption.ciphertextBlob,
      KeyId: encryption.key.arn,
      EncryptionAlgorithm: encryption.encryptionAlgorithm,
    };
  }

  /**
   * Decrypt a ciphertext produced under a key of this simulation.
   */
  decrypt(
    { input }: SimDecryptCommand,
    options?: SimKmsRequestOptions,
  ): SimDecryptCommandOutput {
    simKmsRefuseUnsimulated(input);

    const decryption = this.ciphertextKey.decrypt(
      {
        action: "kms:Decrypt",
        ciphertextBlob: input.CiphertextBlob,
        keyId: input.KeyId,
        encryptionContext: input.EncryptionContext,
        encryptionAlgorithm: input.EncryptionAlgorithm,
      },
      options,
    );

    return {
      $metadata: {},
      Plaintext: decryption.plaintext,
      KeyId: decryption.key.arn,
      EncryptionAlgorithm: decryption.encryptionAlgorithm,
    };
  }
}
