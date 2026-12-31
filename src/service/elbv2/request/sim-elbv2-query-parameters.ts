/**
 * One key and value of a query string, as they were sent.
 */
export interface SimElbV2QueryParameter {
  readonly key: string;
  readonly value: string;
}

/**
 * Split one query string pair, where a key on its own has an empty value.
 */
function queryParameter(pair: string): SimElbV2QueryParameter {
  const separator = pair.indexOf("=");

  if (separator === -1) {
    return { key: pair, value: "" };
  }

  return { key: pair.slice(0, separator), value: pair.slice(separator + 1) };
}

/**
 * Read the parameters of a query string in the order they were sent.
 *
 * The query string is read as it arrived rather than through URLSearchParams,
 * because real ELB does not decode percent escapes and leaves decoding to the
 * function. A handler therefore reads `a%2Bb` as it was sent, rather than the
 * `a+b` that decoding it here would produce.
 */
export function simElbV2QueryParameters(
  url: URL,
): readonly SimElbV2QueryParameter[] {
  return url.search
    .replace(/^\?/u, "")
    .split("&")
    .filter((pair) => pair !== "")
    .map((pair) => queryParameter(pair));
}
