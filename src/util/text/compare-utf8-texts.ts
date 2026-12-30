const firstSurrogate = 0xd8_00;

/**
 * Compare two strings by their UTF-8 bytes, which is how S3 orders Object keys
 * and how DynamoDB orders string values.
 *
 * JavaScript compares strings by UTF-16 code units, which puts characters above
 * the basic plane before ones like `U+FFFD` rather than after them. Below
 * the surrogates the two orders agree, and the first difference settles it.
 * Anything else is encoded and compared as bytes.
 */
export function compareUtf8Texts(first: string, second: string): number {
  if (first === second) {
    return 0;
  }

  const shared = Math.min(first.length, second.length);
  let at = 0;

  while (at < shared && first.codePointAt(at) === second.codePointAt(at)) {
    at += 1;
  }

  if (at === shared) {
    return first.length - second.length;
  }

  const left = first.codePointAt(at);
  const right = second.codePointAt(at);

  if (
    left !== undefined &&
    right !== undefined &&
    left < firstSurrogate &&
    right < firstSurrogate
  ) {
    return left - right;
  }

  return Buffer.compare(
    Buffer.from(first, "utf8"),
    Buffer.from(second, "utf8"),
  );
}
