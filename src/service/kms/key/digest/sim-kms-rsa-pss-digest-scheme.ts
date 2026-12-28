import {
  constants,
  createHash,
  privateEncrypt,
  publicDecrypt,
  randomBytes,
} from "node:crypto";
import type {
  SimKmsDigestScheme,
  SimKmsKeyPair,
} from "./sim-kms-digest-scheme.js";
import { SimKmsMgf1Mask } from "./sim-kms-mgf1-mask.js";

/**
 * The byte every encoded message ends with.
 */
const trailer = Buffer.from([0xbc]);

/**
 * RSASSA-PSS over a digest, with a salt the length of the digest.
 *
 * This is the EMSA-PSS encoding of RFC 8017 section 9.1, applied to the digest
 * and then signed with raw RSA. Every KMS RSA key has a modulus of a whole
 * number of bytes, which leaves exactly one unused bit at the top of the
 * encoded message.
 */
export class SimKmsRsaPssDigestScheme implements SimKmsDigestScheme {
  constructor(private readonly hashName: string) {}

  /**
   * Sign a digest, drawing a fresh random salt for every signature.
   */
  sign(digest: Uint8Array, keyPair: SimKmsKeyPair): Uint8Array {
    const modulusLength = this.modulusLength(keyPair);
    const salt = randomBytes(digest.length);
    const hash = this.saltedHash(digest, salt);
    const block = this.mask(hash).applyTo(this.dataBlock(salt, modulusLength));

    return Uint8Array.from(
      privateEncrypt(
        { key: keyPair.privateKey, padding: constants.RSA_NO_PADDING },
        Buffer.concat([block, hash, trailer]),
      ),
    );
  }

  /**
   * Check a signature over a digest, by recovering its salt and encoding the
   * digest again with it.
   */
  verify(
    digest: Uint8Array,
    signature: Uint8Array,
    keyPair: SimKmsKeyPair,
  ): boolean {
    const encoded = this.recovered(signature, keyPair);

    if (encoded === undefined) {
      return false;
    }

    const hashStart = encoded.length - digest.length - trailer.length;
    const hash = encoded.subarray(hashStart, -trailer.length);
    const dataBlock = this.mask(hash).applyTo(encoded.subarray(0, hashStart));
    const salt = dataBlock.subarray(-digest.length);

    return (
      encoded.subarray(-trailer.length).equals(trailer) &&
      dataBlock.equals(this.dataBlock(salt, encoded.length)) &&
      hash.equals(this.saltedHash(digest, salt))
    );
  }

  /**
   * Undo the raw RSA signature, or `undefined` where the bytes are not a
   * signature this modulus could have made.
   */
  private recovered(
    signature: Uint8Array,
    keyPair: SimKmsKeyPair,
  ): Buffer | undefined {
    if (signature.length !== this.modulusLength(keyPair)) {
      return undefined;
    }

    try {
      return publicDecrypt(
        { key: keyPair.publicKey, padding: constants.RSA_NO_PADDING },
        signature,
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The salt behind its padding, as long as the encoded message leaves room
   * for.
   */
  private dataBlock(salt: Uint8Array, encodedLength: number): Buffer {
    const block = Buffer.alloc(encodedLength - salt.length - trailer.length);
    block[block.length - salt.length - 1] = 1;
    block.set(salt, block.length - salt.length);

    return block;
  }

  private saltedHash(digest: Uint8Array, salt: Uint8Array): Buffer {
    return createHash(this.hashName)
      .update(Buffer.alloc(8))
      .update(digest)
      .update(salt)
      .digest();
  }

  private mask(seed: Uint8Array): SimKmsMgf1Mask {
    return new SimKmsMgf1Mask(this.hashName, seed);
  }

  private modulusLength(keyPair: SimKmsKeyPair): number {
    return (keyPair.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) / 8;
  }
}
