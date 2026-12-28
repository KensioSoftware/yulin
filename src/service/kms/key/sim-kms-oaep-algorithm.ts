import { constants, type KeyObject, type RsaPrivateKey } from "node:crypto";
import { assertDefined } from "../../../util/type-guard/defined.js";

interface SimKmsOaepHash {
  readonly name: string;
  readonly length: number;
}

/**
 * The hash each RSAES-OAEP algorithm names, and its length in bytes.
 */
const oaepHashes: ReadonlyMap<string, SimKmsOaepHash> = new Map([
  ["RSAES_OAEP_SHA_1", { name: "sha1", length: 20 }],
  ["RSAES_OAEP_SHA_256", { name: "sha256", length: 32 }],
]);

/**
 * One KMS RSAES-OAEP algorithm, translated into what Node's crypto needs.
 */
export class SimKmsOaepAlgorithm {
  private readonly hash: SimKmsOaepHash;

  constructor(name: string) {
    const hash = oaepHashes.get(name);
    assertDefined(hash, `OAEP hash for encryption algorithm ${name}`);

    this.hash = hash;
  }

  /**
   * The key input for encrypting or decrypting under this algorithm.
   */
  keyInput(key: KeyObject): RsaPrivateKey {
    return {
      key,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: this.hash.name,
    };
  }

  /**
   * The largest plaintext a key has room for. The padding takes two hashes and
   * two bytes of the modulus.
   */
  maxPlaintextBytes(key: KeyObject): number {
    const modulusLength = key.asymmetricKeyDetails?.modulusLength ?? 0;

    return modulusLength / 8 - 2 * this.hash.length - 2;
  }
}
