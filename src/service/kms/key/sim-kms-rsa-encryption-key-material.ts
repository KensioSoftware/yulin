import { privateDecrypt, publicEncrypt } from "node:crypto";
import {
  SimKmsInvalidCiphertextException,
  SimKmsValidationException,
} from "../error/sim-kms.error.js";
import type { SimKmsEncryptionContext } from "./sim-kms-encryption-context.js";
import { SimKmsKeyPairMaterial } from "./sim-kms-key-pair-material.js";
import { SimKmsOaepAlgorithm } from "./sim-kms-oaep-algorithm.js";

/**
 * The key pair of one simulated asymmetric KMS encryption key.
 *
 * A ciphertext is the bare RSA ciphertext, with nothing of KMS's own around
 * it. Anything holding the public key can encrypt for this key outside the
 * simulation, and this key decrypts it. The ciphertext also names no key,
 * which is why Decrypt has to.
 */
export class SimKmsRsaEncryptionKeyMaterial extends SimKmsKeyPairMaterial {
  /**
   * Encrypt plaintext with the public key.
   */
  override encrypt(
    plaintext: Uint8Array,
    encryptionContext: SimKmsEncryptionContext | undefined,
    algorithm: string,
  ): Uint8Array {
    this.refuseContext(encryptionContext);

    const { publicKey } = this.keyPair;
    const oaep = new SimKmsOaepAlgorithm(algorithm);
    this.requireFits(plaintext, oaep.maxPlaintextBytes(publicKey));

    return Uint8Array.from(publicEncrypt(oaep.keyInput(publicKey), plaintext));
  }

  /**
   * Decrypt a ciphertext with the private key.
   */
  override decrypt(
    ciphertext: Uint8Array,
    encryptionContext: SimKmsEncryptionContext | undefined,
    algorithm: string,
  ): Uint8Array {
    this.refuseContext(encryptionContext);
    const oaep = new SimKmsOaepAlgorithm(algorithm);

    try {
      return Uint8Array.from(
        privateDecrypt(oaep.keyInput(this.keyPair.privateKey), ciphertext),
      );
    } catch {
      throw new SimKmsInvalidCiphertextException(
        `The ciphertext could not be decrypted with key ${this.keyArn} and ${algorithm}: it was produced with a different key or algorithm, or has been altered`,
      );
    }
  }

  /**
   * Refuse a plaintext the key has no room for.
   */
  private requireFits(plaintext: Uint8Array, limit: number): void {
    if (plaintext.length > limit) {
      throw new SimKmsValidationException(
        `Plaintext of ${String(plaintext.length)} bytes exceeds the ${String(limit)} byte limit for this ${this.keySpec.name} key and algorithm`,
      );
    }
  }

  /**
   * RSA has nowhere to bind an encryption context, and dropping one would let
   * a caller believe it had been checked.
   */
  private refuseContext(context: SimKmsEncryptionContext | undefined): void {
    if (context !== undefined && Object.keys(context).length > 0) {
      throw new SimKmsValidationException(
        `EncryptionContext cannot be used with key ${this.keyArn}: only a symmetric encryption key supports one`,
      );
    }
  }
}
