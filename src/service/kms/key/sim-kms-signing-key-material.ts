import { sign, verify } from "node:crypto";
import { SimKmsKeyPairMaterial } from "./sim-kms-key-pair-material.js";
import type { SimKmsMessage } from "./sim-kms-message.js";
import type { SimKmsSigningAlgorithm } from "./spec/sim-kms-signing-algorithm.js";

/**
 * The key pair of one simulated asymmetric KMS signing key.
 *
 * The pair is a real one and the signatures are real signatures: a signature
 * made here verifies against the public key GetPublicKey hands out, using any
 * verifier, and one made over a different message does not. ECDSA signatures
 * come out DER encoded, which is the encoding real KMS returns.
 */
export class SimKmsSigningKeyMaterial extends SimKmsKeyPairMaterial {
  /**
   * Sign a message, or a digest of one, under this key.
   */
  override sign(
    message: SimKmsMessage,
    algorithm: SimKmsSigningAlgorithm,
  ): Uint8Array {
    if (message.isDigest) {
      return algorithm.digestScheme.sign(message.bytes, this.keyPair);
    }

    return Uint8Array.from(
      sign(
        algorithm.digest,
        message.bytes,
        algorithm.keyInput(this.keyPair.privateKey),
      ),
    );
  }

  /**
   * Check a signature made under this key.
   */
  override verify(
    message: SimKmsMessage,
    signature: Uint8Array,
    algorithm: SimKmsSigningAlgorithm,
  ): boolean {
    if (message.isDigest) {
      return algorithm.digestScheme.verify(
        message.bytes,
        signature,
        this.keyPair,
      );
    }

    return verify(
      algorithm.digest,
      message.bytes,
      algorithm.keyInput(this.keyPair.publicKey),
      signature,
    );
  }
}
