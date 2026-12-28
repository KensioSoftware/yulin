import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";

/**
 * The conditions a viewer puts on receiving an object it may hold a copy of.
 */
const viewerCopyHeaderNames = [
  "if-modified-since",
  "if-none-match",
  "if-range",
];

/**
 * The request asking the Origin whether an expired entry has changed, or none
 * where the entry has neither an `ETag` nor a `Last-Modified` to ask by.
 *
 * The entry's own conditions take the place of the viewer's. The question is
 * whether the Distribution's copy is current, and the viewer's copy is compared
 * with the answer afterwards. An `If-Match` or `If-Unmodified-Since` is left on
 * for the Origin to refuse the request by.
 */
export function simCfRevalidationRequest(
  request: Request,
  entry: SimCfCacheEntry,
): Request | undefined {
  const conditions = Object.entries(entry.conditionalHeaders);

  if (conditions.length === 0) {
    return undefined;
  }

  const headers = withoutViewerCopy(request.headers);

  for (const [name, value] of conditions) {
    headers.set(name, value);
  }

  return new Request(request, { headers });
}

/**
 * The request a background refresh is made with.
 *
 * The viewer's abort signal is left off it. The viewer already has an answer,
 * and one that hangs up has no bearing on the refresh. Its conditions
 * are left off too, since a 304 to one of them refreshes nothing.
 */
export function simCfBackgroundRequest(request: Request): Request {
  return new Request(request.url, {
    method: request.method,
    headers: withoutViewerCopy(request.headers),
    redirect: request.redirect,
  });
}

function withoutViewerCopy(viewerHeaders: Headers): Headers {
  const headers = new Headers(viewerHeaders);

  for (const name of viewerCopyHeaderNames) {
    headers.delete(name);
  }

  return headers;
}
