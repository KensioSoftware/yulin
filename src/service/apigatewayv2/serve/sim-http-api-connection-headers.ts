/**
 * The headers removed whether or not `Connection` names them. RFC 9110 section
 * 7.6.1 lists the connection ones. Section 11.7 has the two proxy
 * authentication ones apply to the nearest proxy.
 */
const connectionHeaders = [
  "connection",
  "proxy-connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "transfer-encoding",
  "upgrade",
];

/**
 * Remove the headers that describe one connection, and every header the
 * `Connection` header names. An HTTP proxy integration holds a connection to
 * the client and another to the endpoint, and passes neither one's on.
 */
export function stripSimHttpApiConnectionHeaders(headers: Headers): void {
  const named = (headers.get("connection") ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase());

  // Only names the message holds are deleted. `Connection` may hold text that
  // is not a header name, and `Headers.delete` throws on it.
  const held = new Set(headers.keys());

  for (const name of [...connectionHeaders, ...named]) {
    if (held.has(name)) {
      headers.delete(name);
    }
  }
}
