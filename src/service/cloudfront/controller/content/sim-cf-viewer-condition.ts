import { simCfHttpDateInstant } from "../../cache/sim-cf-http-date.js";

/**
 * The answer to a viewer that may already hold what the cache answered with.
 *
 * A viewer sends `If-None-Match` or `If-Modified-Since` for a copy it holds. A
 * copy that is current gets a 304 with no body. `If-None-Match` is the only one
 * read where a viewer sends both, as HTTP says. HTTP gives neither a 304 to
 * answer with outside GET and HEAD.
 *
 * https://www.rfc-editor.org/rfc/rfc9110#section-13.2.2
 */
export function simCfViewerConditionResponse(
  request: Request,
  response: Response,
): Response {
  if (
    !["GET", "HEAD"].includes(request.method) ||
    response.status !== 200 ||
    !viewerHolds(request.headers, response)
  ) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("content-length");

  return new Response(null, { status: 304, headers });
}

function viewerHolds(viewerHeaders: Headers, response: Response): boolean {
  const ifNoneMatch = viewerHeaders.get("if-none-match");

  if (ifNoneMatch !== null) {
    return matchesETag(ifNoneMatch, response.headers.get("etag"));
  }

  const heldInstant = headerInstant(viewerHeaders, "if-modified-since");
  const modifiedInstant = headerInstant(response.headers, "last-modified");

  return (
    heldInstant !== undefined &&
    modifiedInstant !== undefined &&
    modifiedInstant <= heldInstant
  );
}

/**
 * Whether an `If-None-Match` lists an ETag, by the weak comparison HTTP gives
 * this header. A `*` matches any object. An ETag may have a comma inside its
 * quotes, and the list is read a whole ETag at a time.
 */
function matchesETag(ifNoneMatch: string, etag: string | null): boolean {
  if (ifNoneMatch.trim() === "*") {
    return true;
  }

  const listed = new Set<string>(ifNoneMatch.match(/"[^"]*"/gu));

  return etag !== null && listed.has(weakETag(etag));
}

function weakETag(etag: string): string {
  return etag.trim().replace(/^W\//u, "");
}

function headerInstant(headers: Headers, name: string): number | undefined {
  return simCfHttpDateInstant(headers.get(name)?.trim() ?? "");
}
