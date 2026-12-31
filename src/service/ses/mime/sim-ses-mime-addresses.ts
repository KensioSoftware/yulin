/** An address, up to the next comma outside quotes and angle brackets. */
// oxlint-disable-next-line security/detect-unsafe-regex -- each branch starts with a different character
const addressPattern = /(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,"<])+/gu;

/**
 * The addresses of a header such as `To`, each with any display name it has.
 */
export function simSesMimeAddresses(
  header: string | undefined,
): readonly string[] {
  return (header?.match(addressPattern) ?? [])
    .map((address) => address.trim())
    .filter((address) => address !== "");
}
