import { SimKmsValidationException } from "../error/sim-kms.error.js";

/**
 * Require a binary request parameter, within the size KMS accepts for it. The
 * advice ends the message about one that is too long.
 */
export function requireSimKmsBytes(
  name: string,
  bytes: Uint8Array | undefined,
  maxBytes: number,
  advice = "",
): Uint8Array {
  if (bytes === undefined || bytes.length === 0) {
    throw new SimKmsValidationException(`${name} is required`);
  }

  if (bytes.length > maxBytes) {
    throw new SimKmsValidationException(
      `${name} of ${String(bytes.length)} bytes exceeds the ${String(maxBytes)} byte limit${advice}`,
    );
  }

  return bytes;
}
