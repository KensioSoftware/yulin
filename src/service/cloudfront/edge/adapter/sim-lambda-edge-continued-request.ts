import type { LambdaAtEdge } from "../../typings/lambda-at-edge.namespace.js";
import { replacementBody } from "./sim-lambda-edge-body.js";
import { fromEdgeHeaders } from "./sim-lambda-edge-headers.js";

/**
 * The Fetch API Request a handler's request continues as.
 */
export function continuedRequest(
  edgeRequest: LambdaAtEdge.Request,
  originalRequest: Request,
): Request {
  const url = new URL(originalRequest.url);
  url.pathname = edgeRequest.uri;
  url.search = edgeRequest.querystring;

  const headers = fromEdgeHeaders(edgeRequest.headers);
  restoreViewerHost(headers, originalRequest);

  // A replaced body is a different length from the one the viewer sent, and
  // `Content-Length` is read-only to the handler, so the header it hands
  // back still describes the old body. Real CloudFront works the new length
  // out for itself, and dropping the header leaves the transport to do the
  // same.
  if (edgeRequest.body?.action === "replace") {
    headers.delete("content-length");
  }

  return new Request(url, {
    method: edgeRequest.method,
    headers,
    body: replacementBody(edgeRequest, originalRequest),
    duplex: "half",
    redirect: originalRequest.redirect,
    signal: originalRequest.signal,
  });
}

/**
 * Restore the host the request arrived with.
 *
 * `Host` is read-only in a viewer-request event, so a host a handler wrote is
 * discarded. That also keeps the Yulin-local host on the request continuing to
 * the origin, which is the name the rest of the simulation resolves.
 */
function restoreViewerHost(headers: Headers, originalRequest: Request): void {
  const viewerHost = originalRequest.headers.get("host");

  if (viewerHost === null) {
    headers.delete("host");
    return;
  }

  headers.set("host", viewerHost);
}
