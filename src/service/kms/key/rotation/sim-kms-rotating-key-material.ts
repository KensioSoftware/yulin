import { SimKmsInvalidCiphertextException } from "../../error/sim-kms.error.js";
import type { SimKmsEncryptionContext } from "../sim-kms-encryption-context.js";
import { SimKmsKeyMaterial } from "../sim-kms-key-material.js";
import type { SimKmsKeySpec } from "../spec/sim-kms-key-spec.js";
import {
  SimKmsKeyMaterialVersion,
  type SimKmsRotationRecord,
} from "./sim-kms-key-material-version.js";

interface SimKmsRotatingKeyMaterialProperties {
  readonly keyArn: string;
  readonly keySpec: SimKmsKeySpec;

  /**
   * Makes the material of one version.
   */
  readonly make: () => SimKmsKeyMaterial;
}

/**
 * The material of a key that rotates.
 *
 * Encryption uses the newest version. Every earlier version stays, because a
 * rotated KMS key goes on decrypting what it encrypted before the rotation.
 */
export class SimKmsRotatingKeyMaterial extends SimKmsKeyMaterial {
  private readonly make: () => SimKmsKeyMaterial;
  private readonly history = [new SimKmsKeyMaterialVersion()];
  private materials: readonly [SimKmsKeyMaterial, ...SimKmsKeyMaterial[]];

  constructor(properties: SimKmsRotatingKeyMaterialProperties) {
    super({ keyArn: properties.keyArn, keySpec: properties.keySpec });

    this.make = properties.make;
    this.materials = [this.make()];
  }

  /**
   * Every version of the material, oldest first.
   */
  override versions(): readonly SimKmsKeyMaterialVersion[] {
    return this.history;
  }

  /**
   * Put new material into use.
   */
  override rotate(rotation: SimKmsRotationRecord): void {
    this.materials = [this.make(), ...this.materials];
    this.history.push(new SimKmsKeyMaterialVersion(rotation));
  }

  /**
   * Encrypt under the newest version.
   */
  override encrypt(
    plaintext: Uint8Array,
    encryptionContext: SimKmsEncryptionContext | undefined,
    algorithm: string,
  ): Uint8Array {
    return this.materials[0].encrypt(plaintext, encryptionContext, algorithm);
  }

  /**
   * Decrypt under whichever version made the ciphertext.
   *
   * The authentication tag only checks out under the version that wrote it, so
   * each one is tried in turn, newest first.
   */
  override decrypt(
    ciphertext: Uint8Array,
    encryptionContext: SimKmsEncryptionContext | undefined,
    algorithm: string,
  ): Uint8Array {
    let refusal: unknown;

    for (const material of this.materials) {
      try {
        return material.decrypt(ciphertext, encryptionContext, algorithm);
      } catch (error) {
        if (!(error instanceof SimKmsInvalidCiphertextException)) {
          throw error;
        }

        refusal = error;
      }
    }

    throw refusal;
  }
}
