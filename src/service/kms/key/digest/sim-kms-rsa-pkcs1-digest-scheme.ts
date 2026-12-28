import { constants, privateEncrypt } from "node:crypto";
import type {
  SimKmsDigestScheme,
  SimKmsKeyPair,
} from "./sim-kms-digest-scheme.js";

/**
 * RSASSA-PKCS1-v1_5 over a digest.
 *
 * What this scheme signs is the digest behind a fixed DER prefix naming the
 * hash. `privateEncrypt` applies the signature padding and does no hashing of
 * its own.
 */
export class SimKmsRsaPkcs1DigestScheme implements SimKmsDigestScheme {
  /**
   * The prefix is the one RFC 8017 section 9.2 gives the hash.
   */
  constructor(private readonly digestInfoPrefix: Uint8Array) {}

  /**
   * Sign a digest.
   */
  sign(digest: Uint8Array, keyPair: SimKmsKeyPair): Uint8Array {
    return Uint8Array.from(
      privateEncrypt(
        { key: keyPair.privateKey, padding: constants.RSA_PKCS1_PADDING },
        Buffer.concat([this.digestInfoPrefix, digest]),
      ),
    );
  }

  /**
   * Check a signature over a digest. This scheme is deterministic, and a good
   * signature is the one signing again produces.
   */
  verify(
    digest: Uint8Array,
    signature: Uint8Array,
    keyPair: SimKmsKeyPair,
  ): boolean {
    return Buffer.from(this.sign(digest, keyPair)).equals(signature);
  }
}
