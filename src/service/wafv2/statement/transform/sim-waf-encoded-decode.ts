/**
 * Decode a base64 value. One that is not valid base64 is left as it stands,
 * and so is one without its padding. RFC 4648 requires the padding, and AWS
 * calls BASE64_DECODE_EXT the forgiving one of the two.
 */
export function simWafBase64Decode(value: string): string {
  return value.length % 4 === 0 && /^[\d+/A-Za-z]+={0,2}$/u.test(value)
    ? fromBase64(value)
    : value;
}

/**
 * Decode a base64 value, passing over the characters that are not base64.
 */
export function simWafBase64DecodeExtended(value: string): string {
  return fromBase64(value.replaceAll(/[^\d+/A-Za-z]/gu, ""));
}

/**
 * Decode a value written as pairs of hexadecimal digits. Any other is left as
 * it stands.
 */
export function simWafHexDecode(value: string): string {
  // oxlint-disable-next-line security/detect-unsafe-regex -- each pass takes two digits.
  return /^(?:[\dA-Fa-f]{2})+$/u.test(value)
    ? Buffer.from(value, "hex").toString("utf8")
    : value;
}

/**
 * Decode the SQL hexadecimal literals in a value. `0x414243` is `ABC`.
 */
export function simWafSqlHexDecode(value: string): string {
  // oxlint-disable-next-line security/detect-unsafe-regex -- each pass takes two digits.
  return value.replaceAll(/0x((?:[\da-f]{2})+)/giu, (_, digits: string) =>
    simWafHexDecode(digits),
  );
}

function fromBase64(value: string): string {
  return Buffer.from(value, "base64").toString("utf8");
}
