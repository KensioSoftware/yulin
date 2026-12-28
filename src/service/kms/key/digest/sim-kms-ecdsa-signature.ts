import {
  simKmsIntegerFromBytes,
  simKmsIntegerToBytes,
} from "./sim-kms-big-integer.js";

const sequenceTag = 0x30;
const integerTag = 0x02;

/**
 * The first length needing the long form, where one byte says how many length
 * bytes follow. A P-521 signature is the only one that reaches it.
 */
const longFormLength = 0x80;
const longFormMarker = 0x81;

/**
 * The two integers of an ECDSA signature, and their DER encoding.
 *
 * DER is the encoding KMS returns and the one Node and OpenSSL read by
 * default.
 */
export class SimKmsEcdsaSignature {
  constructor(
    public readonly r: bigint,
    public readonly s: bigint,
  ) {}

  /**
   * Read a DER signature, or `undefined` where the bytes are not one.
   *
   * DER gives every value exactly one encoding. Encoding what was read and
   * comparing the bytes therefore refuses every malformed input at once.
   */
  static fromDer(der: Uint8Array): SimKmsEcdsaSignature | undefined {
    const bytes = Buffer.from(der);
    const body = bytes.subarray(bytes[1] === longFormMarker ? 3 : 2);
    const rEnd = 2 + (body[1] ?? 0);
    const signature = new SimKmsEcdsaSignature(
      simKmsIntegerFromBytes(body.subarray(2, rEnd)),
      simKmsIntegerFromBytes(body.subarray(rEnd + 2)),
    );

    return signature.toDer().equals(bytes) ? signature : undefined;
  }

  /**
   * Write the signature as a DER sequence of two integers.
   */
  toDer(): Buffer {
    const body = Buffer.concat([
      this.derInteger(this.r),
      this.derInteger(this.s),
    ]);
    const length =
      body.length < longFormLength
        ? [body.length]
        : [longFormMarker, body.length];

    return Buffer.concat([Buffer.from([sequenceTag, ...length]), body]);
  }

  /**
   * A DER integer is signed, and a value whose top bit is set takes a leading
   * zero byte to stay positive.
   */
  private derInteger(value: bigint): Buffer {
    const bitLength = value === 0n ? 0 : value.toString(2).length;
    const bytes = simKmsIntegerToBytes(value, Math.floor(bitLength / 8) + 1);

    return Buffer.concat([Buffer.from([integerTag, bytes.length]), bytes]);
  }
}
