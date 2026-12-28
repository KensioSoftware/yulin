import {
  constants,
  createHash,
  type KeyObject,
  type SignKeyObjectInput,
} from "node:crypto";
import type { SimKmsDigestScheme } from "../digest/sim-kms-digest-scheme.js";
import { SimKmsRsaPssDigestScheme } from "../digest/sim-kms-rsa-pss-digest-scheme.js";

interface SimKmsSigningAlgorithmProperties {
  readonly name: string;
  readonly digest: string;

  /**
   * How this algorithm signs a digest the caller computed.
   */
  readonly digestScheme: SimKmsDigestScheme;
}

/**
 * One KMS signing algorithm, translated into what Node's crypto needs.
 *
 * The AWS name carries two things: the digest to hash the message with, and,
 * for RSA, which of the two padding schemes to use. Both signatures are real,
 * so the padding has to be the padding AWS uses rather than whichever one Node
 * defaults to.
 */
export class SimKmsSigningAlgorithm {
  public readonly name: string;
  public readonly digest: string;
  public readonly digestScheme: SimKmsDigestScheme;

  constructor(properties: SimKmsSigningAlgorithmProperties) {
    this.name = properties.name;
    this.digest = properties.digest;
    this.digestScheme = properties.digestScheme;
  }

  /**
   * How many bytes a digest signed under this algorithm holds.
   */
  get digestLength(): number {
    return createHash(this.digest).digest().length;
  }

  /**
   * The key input for a sign or verify call under this algorithm.
   *
   * RSASSA-PSS needs the padding named and a salt the length of the digest,
   * which is what KMS signs with. Everything else takes the key on its own:
   * PKCS#1 v1.5 is Node's default RSA padding, and an EC key has no padding to
   * choose.
   */
  keyInput(key: KeyObject): KeyObject | SignKeyObjectInput {
    if (!(this.digestScheme instanceof SimKmsRsaPssDigestScheme)) {
      return key;
    }

    return {
      key,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
    };
  }
}
