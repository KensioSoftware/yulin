/**
 * The headers of a 304 that describe the 304 itself. The rest of its headers
 * update the ones held.
 */
const notModifiedOwnHeaders = new Set([
  "content-encoding",
  "content-length",
  "content-type",
  "transfer-encoding",
]);

/**
 * The response an entry holds, with its headers brought up to date by the 304
 * the Origin answered with.
 */
export function simCfRevalidatedResponse(
  held: Response,
  notModified: Response,
): Response {
  for (const [name, value] of notModified.headers) {
    if (!notModifiedOwnHeaders.has(name)) {
      held.headers.set(name, value);
    }
  }

  return held;
}
