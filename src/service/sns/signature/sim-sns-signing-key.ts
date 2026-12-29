import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  type KeyPairKeyObjectResult,
} from "node:crypto";
import { Memo } from "../../../util/memo/memo.js";
import {
  simSnsSelfSignedCertificatePem,
  simSnsSerialNumber,
} from "./sim-sns-certificate.js";

/**
 * The RSA modulus size real SNS signs with.
 */
const modulusLength = 2048;

/**
 * How many characters of the key's digest name the certificate.
 *
 * Real SNS puts an opaque hash in the certificate's file name. This is the
 * same idea, and it means the URL names the key it actually belongs to.
 */
const fingerprintLength = 32;

/**
 * The key pair every simulated SNS scope in this process signs with.
 *
 * Generating 2048-bit RSA takes tens of milliseconds, and a test suite makes
 * many simulations. The certificate still belongs to one scope, because its
 * subject names the regional host.
 */
const sharedKeyPair = new Memo<KeyPairKeyObjectResult>();

function signingKeyPair(): KeyPairKeyObjectResult {
  return sharedKeyPair.getOrCreate("rsa", () =>
    generateKeyPairSync("rsa", { modulusLength }),
  );
}

/**
 * The key one simulated SNS scope signs its messages with.
 *
 * The key material is real, generated with `node:crypto`, and the signature is
 * a real SHA1withRSA signature over the string real SNS signs. A verifier can
 * therefore check a delivered message against the certificate, rather than
 * being handed a `Signature` field it has no way to use.
 */
export class SimSnsSigningKey {
  public readonly fingerprint: string;
  public readonly certificatePem: string;

  private readonly privateKey: KeyObject;
  private lastSigned:
    | { readonly canonicalMessage: string; readonly signature: string }
    | undefined;

  private constructor(subjectName: string) {
    const { privateKey, publicKey } = signingKeyPair();
    const digest = createHash("sha256")
      .update(publicKey.export({ type: "spki", format: "der" }))
      .digest();

    this.privateKey = privateKey;
    this.fingerprint = digest.toString("hex").slice(0, fingerprintLength);
    this.certificatePem = simSnsSelfSignedCertificatePem({
      privateKey,
      publicKey,
      subjectName,
      serialNumber: simSnsSerialNumber(digest),
    });
  }

  /**
   * Make the signing key for a simulated SNS scope.
   *
   * The first scope to deliver a message generates the key pair, because
   * generating 2048-bit RSA takes long enough to notice and most
   * simulated SNS scopes in a test suite never deliver anything. Nothing is
   * written to disk, and no key material is committed: a private key in the
   * repository would set off secret scanners for no gain.
   */
  static generate(subjectName: string): SimSnsSigningKey {
    return new SimSnsSigningKey(subjectName);
  }

  /**
   * Sign the canonical form of a message, as real SNS signs it.
   *
   * Signature version 1 is SHA1withRSA, and the signature travels base64
   * encoded in the envelope. SHA-1 is weak, and it is what real SNS uses for
   * version 1: a simulation signing with something else would produce a
   * signature a real verifier could not check.
   *
   * The last signature is kept. Every subscriber to a topic receives the same
   * canonical message, and signing it again gives the same bytes.
   */
  sign(canonicalMessage: string): string {
    if (this.lastSigned?.canonicalMessage !== canonicalMessage) {
      this.lastSigned = {
        canonicalMessage,
        signature: this.signatureOf(canonicalMessage),
      };
    }

    return this.lastSigned.signature;
  }

  private signatureOf(canonicalMessage: string): string {
    return createSign("RSA-SHA1")
      .update(canonicalMessage, "utf8")
      .sign(this.privateKey)
      .toString("base64");
  }
}
