/**
 * Read big-endian bytes as an unsigned integer.
 */
export function simKmsIntegerFromBytes(bytes: Uint8Array): bigint {
  return BigInt(`0x0${Buffer.from(bytes).toString("hex")}`);
}

/**
 * Write an unsigned integer as big-endian bytes of a fixed length.
 */
export function simKmsIntegerToBytes(value: bigint, length: number): Buffer {
  return Buffer.from(value.toString(16).padStart(length * 2, "0"), "hex");
}

/**
 * The remainder of a division, never negative.
 */
export function simKmsModulo(value: bigint, modulus: bigint): bigint {
  const remainder = value % modulus;

  return remainder < 0n ? remainder + modulus : remainder;
}

/**
 * The inverse of a value modulo a prime, by the extended Euclidean algorithm.
 */
export function simKmsInverse(value: bigint, modulus: bigint): bigint {
  let [previous, current] = [modulus, simKmsModulo(value, modulus)];
  let [previousFactor, factor] = [0n, 1n];

  while (current !== 0n) {
    const quotient = previous / current;
    [previous, current] = [current, previous - quotient * current];
    [previousFactor, factor] = [factor, previousFactor - quotient * factor];
  }

  return simKmsModulo(previousFactor, modulus);
}
