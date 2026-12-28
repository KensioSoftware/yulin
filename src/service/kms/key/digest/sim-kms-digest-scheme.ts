import type { KeyObject } from "node:crypto";

/**
 * The two halves of an asymmetric KMS key.
 */
export interface SimKmsKeyPair {
  readonly publicKey: KeyObject;
  readonly privateKey: KeyObject;
}

/**
 * Signs and verifies a digest the caller has already computed, which is what a
 * request with `MessageType: DIGEST` carries.
 *
 * `crypto.sign` always hashes what it is given. Signing a digest through it
 * hashes the digest again, and the signature then verifies against the digest
 * where KMS makes one that verifies against the message. Each scheme here
 * builds the signature from the primitive below that hashing step, and the
 * result verifies in any ordinary verifier given the original message.
 */
export interface SimKmsDigestScheme {
  /**
   * Sign a digest with the private half of a key pair.
   */
  sign(digest: Uint8Array, keyPair: SimKmsKeyPair): Uint8Array;

  /**
   * Check a signature over a digest.
   */
  verify(
    digest: Uint8Array,
    signature: Uint8Array,
    keyPair: SimKmsKeyPair,
  ): boolean;
}
