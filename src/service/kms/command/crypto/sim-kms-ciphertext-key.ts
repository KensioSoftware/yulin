import {
  SimKmsIncorrectKeyException,
  SimKmsInvalidCiphertextException,
} from "../../error/sim-kms.error.js";
import { SimKmsCiphertextBlob } from "../../key/sim-kms-ciphertext-blob.js";
import type { SimKmsEncryptionContext } from "../../key/sim-kms-encryption-context.js";
import type { SimKmsKey } from "../../key/sim-kms-key.js";
import { simKmsSymmetricKeySpecName } from "../../key/spec/sim-kms-key-specs.js";
import type { SimKmsKeyAccess } from "../authorize/sim-kms-key-access.js";
import { simKmsEncryptionConditions } from "../authorize/sim-kms-request-conditions.js";
import { requireSimKmsBytes } from "../sim-kms-bytes.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

/**
 * The largest ciphertext Decrypt and ReEncrypt accept.
 */
const maxCiphertextBytes = 6144;

/**
 * What Decrypt says about the ciphertext it is given, and ReEncrypt about its
 * source.
 */
export interface SimKmsDecryptionRequest {
  readonly action: string;
  readonly ciphertextBlob: Uint8Array | undefined;
  readonly keyId: string | undefined;
  readonly encryptionContext: SimKmsEncryptionContext | undefined;
  readonly encryptionAlgorithm: string | undefined;
}

export interface SimKmsDecryption {
  readonly key: SimKmsKey;
  readonly plaintext: Uint8Array;
  readonly encryptionAlgorithm: string;
}

/**
 * Finds the key behind a ciphertext, and decrypts with it.
 *
 * A symmetric ciphertext names its own key, which leaves the KeyId optional.
 * Supplying one asks KMS to check that expectation. An RSA ciphertext names
 * nothing, and the KeyId is the only way to the key.
 */
export class SimKmsCiphertextKey {
  private readonly blob = new SimKmsCiphertextBlob();

  constructor(private readonly access: SimKmsKeyAccess) {}

  /**
   * Decrypt a ciphertext, once the caller is authorized on the key behind it.
   */
  decrypt(
    request: SimKmsDecryptionRequest,
    options: SimKmsRequestOptions | undefined,
  ): SimKmsDecryption {
    const encryptionAlgorithm =
      request.encryptionAlgorithm ?? simKmsSymmetricKeySpecName;
    const ciphertext = requireSimKmsBytes(
      "CiphertextBlob",
      request.ciphertextBlob,
      maxCiphertextBytes,
    );
    const conditions = simKmsEncryptionConditions(
      encryptionAlgorithm,
      request.encryptionContext,
    );

    const isSelfNaming =
      request.keyId === undefined &&
      encryptionAlgorithm === simKmsSymmetricKeySpecName;
    const key = isSelfNaming
      ? this.behind(ciphertext)
      : this.access.named(request.action, request.keyId, options, conditions);

    if (isSelfNaming) {
      this.access.authorize(request.action, key, options, conditions);
    }

    key.keySpec.requireEncryptionAlgorithm(encryptionAlgorithm);
    this.requireExpected(ciphertext, key);

    return {
      key,
      plaintext: key.decrypt(
        ciphertext,
        request.encryptionContext,
        encryptionAlgorithm,
      ),
      encryptionAlgorithm,
    };
  }

  /**
   * Find the key a symmetric ciphertext was produced under.
   *
   * A blob naming a key this scope does not have is an unreadable ciphertext
   * rather than a missing key, because the caller never named the key and so
   * cannot be told which one is missing.
   */
  private behind(ciphertext: Uint8Array): SimKmsKey {
    const key = this.access.keys.find(this.blob.decode(ciphertext).keyArn);

    if (key === undefined) {
      throw new SimKmsInvalidCiphertextException();
    }

    return key;
  }

  /**
   * Check the key in use against the one a symmetric ciphertext names.
   */
  private requireExpected(ciphertext: Uint8Array, key: SimKmsKey): void {
    if (key.keySpec.isAsymmetric) {
      return;
    }

    if (this.blob.decode(ciphertext).keyArn !== key.arn) {
      throw new SimKmsIncorrectKeyException(
        `The ciphertext was not encrypted under the key '${key.arn}'`,
      );
    }
  }
}
