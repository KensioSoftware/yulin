import {
  SimKmsInvalidKeyUsageException,
  SimKmsUnsupportedOperationException,
} from "../error/sim-kms.error.js";
import type {
  SimKmsKeyMaterialVersion,
  SimKmsRotationRecord,
} from "./rotation/sim-kms-key-material-version.js";
import type { SimKmsSigningAlgorithm } from "./spec/sim-kms-signing-algorithm.js";
import type { SimKmsKeySpec } from "./spec/sim-kms-key-spec.js";
import type { SimKmsEncryptionContext } from "./sim-kms-encryption-context.js";
import type { SimKmsMessage } from "./sim-kms-message.js";

interface SimKmsKeyMaterialProperties {
  readonly keyArn: string;
  readonly keySpec: SimKmsKeySpec;
}

/**
 * The key material of one simulated KMS key, and the operations that use it.
 *
 * The bytes are generated in the subclass and never leave, exactly as real key
 * material never leaves KMS. That is a modelling choice rather than a security
 * boundary, since this all runs in one process and anything sharing that
 * process can reach the object.
 *
 * Every operation is declared here and refused by default, because that is how
 * AWS answers one: an `Encrypt` against a signing key is not an unknown
 * operation, it is `InvalidKeyUsageException` on a key that cannot do it. A
 * subclass overrides the operations its usage allows and inherits the refusal
 * for the rest.
 */
export abstract class SimKmsKeyMaterial {
  public readonly keySpec: SimKmsKeySpec;

  protected readonly keyArn: string;

  constructor(properties: SimKmsKeyMaterialProperties) {
    this.keyArn = properties.keyArn;
    this.keySpec = properties.keySpec;
  }

  /**
   * Encrypt plaintext under this key, binding the encryption context.
   */
  encrypt(
    _plaintext: Uint8Array,
    _encryptionContext: SimKmsEncryptionContext | undefined,
    _algorithm: string,
  ): Uint8Array {
    throw this.notForThisUsage("Encrypt");
  }

  /**
   * Decrypt a ciphertext produced under this key.
   */
  decrypt(
    _ciphertext: Uint8Array,
    _encryptionContext: SimKmsEncryptionContext | undefined,
    _algorithm: string,
  ): Uint8Array {
    throw this.notForThisUsage("Decrypt");
  }

  /**
   * Sign a message, or a digest of one, under this key.
   */
  sign(
    _message: SimKmsMessage,
    _algorithm: SimKmsSigningAlgorithm,
  ): Uint8Array {
    throw this.notForThisUsage("Sign");
  }

  /**
   * Check a signature made under this key.
   */
  verify(
    _message: SimKmsMessage,
    _signature: Uint8Array,
    _algorithm: SimKmsSigningAlgorithm,
  ): boolean {
    throw this.notForThisUsage("Verify");
  }

  /**
   * Generate the MAC of a message under this key.
   */
  generateMac(_message: Uint8Array): Uint8Array {
    throw this.notForThisUsage("GenerateMac");
  }

  /**
   * Check a MAC made under this key.
   */
  verifyMac(_message: Uint8Array, _mac: Uint8Array): boolean {
    throw this.notForThisUsage("VerifyMac");
  }

  /**
   * This key's public key, as DER SubjectPublicKeyInfo.
   *
   * A symmetric key has no public key at all, which real KMS reports as an
   * unsupported operation rather than as a key usage that does not allow it.
   */
  publicKeyDer(): Uint8Array {
    throw new SimKmsUnsupportedOperationException(
      `GetPublicKey cannot be used with key ${this.keyArn}: its KeySpec is ${this.keySpec.name}, which holds no public key`,
    );
  }

  /**
   * Every version of this material, oldest first. Only symmetric material
   * rotates, and any other has no versions to speak of.
   */
  versions(): readonly SimKmsKeyMaterialVersion[] {
    throw this.doesNotRotate();
  }

  /**
   * Put new material into use, keeping what came before it for decryption.
   */
  rotate(_rotation: SimKmsRotationRecord): void {
    throw this.doesNotRotate();
  }

  private doesNotRotate(): SimKmsUnsupportedOperationException {
    return new SimKmsUnsupportedOperationException(
      `Key ${this.keyArn} does not rotate: its KeySpec is ${this.keySpec.name}, and only symmetric encryption keys do`,
    );
  }

  /**
   * The refusal for an operation this key's usage does not allow.
   */
  private notForThisUsage(operation: string): SimKmsInvalidKeyUsageException {
    return new SimKmsInvalidKeyUsageException(
      `${operation} cannot be used with key ${this.keyArn}: its KeyUsage is ${this.keySpec.keyUsage}`,
    );
  }
}
