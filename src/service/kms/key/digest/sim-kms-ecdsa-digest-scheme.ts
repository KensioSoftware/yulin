import { createECDH, randomBytes, type KeyObject } from "node:crypto";
import {
  simKmsIntegerFromBytes,
  simKmsIntegerToBytes,
  simKmsInverse,
  simKmsModulo,
} from "./sim-kms-big-integer.js";
import type {
  SimKmsDigestScheme,
  SimKmsKeyPair,
} from "./sim-kms-digest-scheme.js";
import { SimKmsEcdsaSignature } from "./sim-kms-ecdsa-signature.js";

/**
 * Extra random bytes drawn for a scalar, which make the bias left by reducing
 * it modulo the order negligible.
 */
const scalarMarginBytes = 8;

/**
 * ECDSA over a digest, on one curve.
 *
 * Node has no ECDSA primitive that skips hashing, but its ECDH does the one
 * hard step, multiplying the curve's base point by a scalar. The rest is
 * arithmetic modulo the order of the curve, following FIPS 186-5.
 *
 * Every digest KMS pairs with a curve is no longer than the curve's order, so
 * the digest is never truncated here.
 */
export class SimKmsEcdsaDigestScheme implements SimKmsDigestScheme {
  private readonly orderLength: number;

  constructor(
    private readonly namedCurve: string,
    private readonly order: bigint,
  ) {
    this.orderLength = Math.ceil(order.toString(2).length / 8);
  }

  /**
   * Sign a digest, drawing a fresh random nonce for every signature.
   */
  sign(digest: Uint8Array, keyPair: SimKmsKeyPair): Uint8Array {
    const nonce = this.randomScalar();
    const r = this.basePointMultipleX(nonce);
    const s = simKmsModulo(
      simKmsInverse(nonce, this.order) *
        (simKmsIntegerFromBytes(digest) +
          r * this.privateScalar(keyPair.privateKey)),
      this.order,
    );

    return Uint8Array.from(new SimKmsEcdsaSignature(r, s).toDer());
  }

  /**
   * Check a signature over a digest.
   *
   * Verification adds a multiple of the base point to a multiple of the public
   * key. The public key is itself a multiple of the base point, by the private
   * scalar this key holds, which makes the sum a single multiple.
   */
  verify(
    digest: Uint8Array,
    signature: Uint8Array,
    keyPair: SimKmsKeyPair,
  ): boolean {
    const parsed = SimKmsEcdsaSignature.fromDer(signature);

    if (parsed === undefined || !this.isInRange(parsed)) {
      return false;
    }

    const scalar = simKmsModulo(
      simKmsInverse(parsed.s, this.order) *
        (simKmsIntegerFromBytes(digest) +
          parsed.r * this.privateScalar(keyPair.privateKey)),
      this.order,
    );

    return scalar !== 0n && this.basePointMultipleX(scalar) === parsed.r;
  }

  private isInRange({ r, s }: SimKmsEcdsaSignature): boolean {
    return r > 0n && r < this.order && s > 0n && s < this.order;
  }

  /**
   * The x coordinate of a multiple of the base point, modulo the order.
   */
  private basePointMultipleX(scalar: bigint): bigint {
    const ecdh = createECDH(this.namedCurve);
    ecdh.setPrivateKey(simKmsIntegerToBytes(scalar, this.orderLength));

    // An uncompressed point is a marker byte followed by x and then y.
    const point = ecdh.getPublicKey();
    const x = point.subarray(1, 1 + (point.length - 1) / 2);

    return simKmsModulo(simKmsIntegerFromBytes(x), this.order);
  }

  private randomScalar(): bigint {
    const drawn = simKmsIntegerFromBytes(
      randomBytes(this.orderLength + scalarMarginBytes),
    );

    return simKmsModulo(drawn, this.order - 1n) + 1n;
  }

  private privateScalar(privateKey: KeyObject): bigint {
    const { d = "" } = privateKey.export({ format: "jwk" });

    return simKmsIntegerFromBytes(Buffer.from(d, "base64url"));
  }
}
