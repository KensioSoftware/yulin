import type { SimKmsEncryptionContext } from "../../key/sim-kms-encryption-context.js";
import type { SimKmsKey } from "../../key/sim-kms-key.js";
import { simKmsSymmetricKeySpecName } from "../../key/spec/sim-kms-key-specs.js";
import type { SimKmsKeyAccess } from "../authorize/sim-kms-key-access.js";
import { simKmsEncryptionConditions } from "../authorize/sim-kms-request-conditions.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

/**
 * What Encrypt says about the ciphertext it makes, and ReEncrypt about its
 * destination.
 */
export interface SimKmsEncryptionRequest {
  readonly action: string;
  readonly plaintext: Uint8Array;
  readonly keyId: string | undefined;
  readonly encryptionContext: SimKmsEncryptionContext | undefined;
  readonly encryptionAlgorithm: string | undefined;
}

export interface SimKmsEncryption {
  readonly key: SimKmsKey;
  readonly ciphertextBlob: Uint8Array;
  readonly encryptionAlgorithm: string;
}

/**
 * Encrypts under the key a request names, once the caller is authorized on it.
 */
export class SimKmsEncryptionKey {
  constructor(private readonly access: SimKmsKeyAccess) {}

  /**
   * Encrypt a plaintext.
   */
  encrypt(
    request: SimKmsEncryptionRequest,
    options: SimKmsRequestOptions | undefined,
  ): SimKmsEncryption {
    const {
      encryptionContext,
      encryptionAlgorithm = simKmsSymmetricKeySpecName,
    } = request;
    const key = this.access.named(
      request.action,
      request.keyId,
      options,
      simKmsEncryptionConditions(encryptionAlgorithm, encryptionContext),
    );
    key.keySpec.requireEncryptionAlgorithm(encryptionAlgorithm);

    return {
      key,
      ciphertextBlob: key.encrypt(
        request.plaintext,
        encryptionContext,
        encryptionAlgorithm,
      ),
      encryptionAlgorithm,
    };
  }
}
