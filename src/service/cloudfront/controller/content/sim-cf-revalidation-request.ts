import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";

const conditionalHeaderNames = [
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-range",
  "if-unmodified-since",
];

/**
 * The request asking the Origin whether an expired entry has changed, or none
 * where the entry has neither an `ETag` nor a `Last-Modified` to ask by.
 *
 * The entry's own conditions take the place of the viewer's. The question is
 * whether the Distribution's copy is current, and the viewer's copy is compared
 * with the answer afterwards.
 */
export function simCfRevalidationRequest(
  request: Request,
  entry: SimCfCacheEntry,
): Request | undefined {
  const conditions = Object.entries(entry.conditionalHeaders);

  if (conditions.length === 0) {
    return undefined;
  }

  const headers = new Headers(request.headers);

  for (const name of conditionalHeaderNames) {
    headers.delete(name);
  }

  for (const [name, value] of conditions) {
    headers.set(name, value);
  }

  return new Request(request, { headers });
}

/**
 * The request a background refresh is made with.
 *
 * The viewer's abort signal is left off it. The viewer already has an answer,
 * and one that hangs up has no bearing on the refresh.
 */
export function simCfBackgroundRequest(request: Request): Request {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    redirect: request.redirect,
  });
}
