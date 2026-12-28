import { SimKmsValidationException } from "../../error/sim-kms.error.js";
import type { SimKmsMessage } from "../../key/sim-kms-message.js";
import type { SimKmsSigningAlgorithm } from "../../key/spec/sim-kms-signing-algorithm.js";
import { requireSimKmsBytes } from "../sim-kms-bytes.js";

/**
 * What a Message holds where the request says nothing about it.
 */
export const simKmsRawMessageType = "RAW";

const digestMessageType = "DIGEST";

/**
 * The largest message Sign and Verify accept.
 *
 * Real KMS takes 4096 bytes for a RAW message, which is the limit that pushes
 * a caller signing something larger towards hashing it first.
 */
const maxMessageBytes = 4096;

/**
 * The largest signature Verify accepts, which is what an RSA_4096 signature
 * needs room for.
 */
const maxSignatureBytes = 6144;

/**
 * Reads the message a Sign or Verify request carries.
 */
export class SimKmsSignedMessage {
  /**
   * The message to sign or verify, and whether it is already a digest.
   *
   * `EXTERNAL_MU` and `PRE_HASH` belong to the ML-DSA and Edwards curve
   * algorithms, which no simulated key has.
   */
  require(
    message: Uint8Array | undefined,
    messageType: string = simKmsRawMessageType,
  ): SimKmsMessage {
    if (
      messageType !== simKmsRawMessageType &&
      messageType !== digestMessageType
    ) {
      throw new SimKmsValidationException(
        `MessageType '${messageType}' is not simulated: simulated KMS signs ${simKmsRawMessageType} and ${digestMessageType} messages`,
      );
    }

    return {
      bytes: requireSimKmsBytes("Message", message, maxMessageBytes),
      isDigest: messageType === digestMessageType,
    };
  }

  /**
   * Refuse a digest that is not the length the signing algorithm's hash
   * produces. It was made with some other hash, or is not a digest at all.
   */
  requireDigestFits(
    message: SimKmsMessage,
    algorithm: SimKmsSigningAlgorithm,
  ): void {
    if (message.isDigest && message.bytes.length !== algorithm.digestLength) {
      throw new SimKmsValidationException(
        `Digest is invalid length for algorithm ${algorithm.name}: it is ${String(message.bytes.length)} bytes and must be ${String(algorithm.digestLength)}`,
      );
    }
  }

  /**
   * The signature bytes to check.
   *
   * A missing signature is a request AWS refuses before it does any
   * cryptography, so it fails as validation here rather than as a signature
   * that did not verify. The two mean different things to a caller.
   */
  requireSignature(signature: Uint8Array | undefined): Uint8Array {
    return requireSimKmsBytes("Signature", signature, maxSignatureBytes);
  }
}
