import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { stripSimAwsControlHeaders } from "../../iam/request/sim-aws-control-headers.js";
import type { SimHttpApiHttpTarget } from "../api/integration/sim-http-api-http-target.js";
import { simHttpApiDefaultRouteKey } from "../api/route/key/sim-http-api-default-route-key.js";
import { stripSimHttpApiConnectionHeaders } from "./sim-http-api-connection-headers.js";
import type { SimHttpApiIntegrationInvocationInput } from "./sim-http-api-integration-input.js";

/**
 * Build the request an HTTP proxy integration sends to its endpoint.
 *
 * The client's query string and body go through as they arrived, and so do its
 * headers, apart from the ones describing its own connection. The `host`
 * header names the endpoint. The endpoint's hostname is rewritten to
 * its Yulin-local form, where the simulated environment serves it.
 */
export function simHttpApiHttpProxyRequest(
  target: SimHttpApiHttpTarget,
  input: SimHttpApiIntegrationInvocationInput,
): Request {
  const { request } = input;
  const method = target.methodFor(request.method);
  const url = new SimAwsLocalUrl({
    input: endpointUrl(target, input),
  }).toURL();

  const headers = new Headers(request.headers);
  stripSimHttpApiConnectionHeaders(headers);
  headers.set("host", url.host);

  // These headers tell the simulator who a request is from. The endpoint sees
  // an anonymous caller, as it does on AWS.
  stripSimAwsControlHeaders(headers);

  // A Fetch request with either method cannot hold a body.
  if (method === "GET" || method === "HEAD") {
    headers.delete("content-length");

    return new Request(url, { method, headers });
  }

  return new Request(url, {
    method,
    headers,
    body: request.clone().body,
    duplex: "half",
  });
}

/**
 * The endpoint URL one request goes to, before it is made local.
 */
function endpointUrl(
  target: SimHttpApiHttpTarget,
  input: SimHttpApiIntegrationInvocationInput,
): URL {
  const { match, request } = input;
  const url = target.urlFor(match.pathParameters.toRecord());

  // AWS documents a `$default` route as sending the full request path to the
  // integration. Every other route sends the path its URI spells out.
  if (match.route.routeKey === simHttpApiDefaultRouteKey) {
    url.pathname = `${url.pathname.replace(/\/$/u, "")}${requestPath(input)}`;
  }

  url.search = [url.search, new URL(request.url).search]
    .map((search) => search.slice(1))
    .filter((search) => search !== "")
    .join("&");

  return url;
}

/**
 * The path the client asked for, after any stage segment. Route matching drops
 * a trailing slash, and the endpoint is sent as many as the client wrote.
 */
function requestPath(input: SimHttpApiIntegrationInvocationInput): string {
  const { match, rawPath } = input;

  const trailingSlashes = /\/*$/u.exec(rawPath)?.[0] ?? "";
  const path = `/${match.pathAfterStage}`.replace(/\/+$/u, "");

  return `${path}${trailingSlashes}` || "/";
}
