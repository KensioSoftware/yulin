import type { SimHttpApiCors } from "../api/cors/sim-http-api-cors.js";

/**
 * The headers an API's CORS configuration owns. An integration returning one
 * of its own has it dropped.
 */
const corsHeaderNames = [
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-allow-methods",
  "access-control-allow-headers",
  "access-control-expose-headers",
  "access-control-max-age",
];

/**
 * An integration's response with the API's CORS headers in place of its own.
 *
 * An API with no CORS configuration passes on whatever the integration
 * returned.
 */
export function simHttpApiCorsResponse(
  cors: SimHttpApiCors | undefined,
  request: Request,
  response: Response,
): Response {
  if (cors === undefined) {
    return response;
  }

  const headers = new Headers(response.headers);

  for (const name of corsHeaderNames) {
    headers.delete(name);
  }

  for (const [name, value] of cors.headersFor(request)) {
    headers.set(name, value);
  }

  return new Response(response.body, { status: response.status, headers });
}

/**
 * The response the endpoint answers an `OPTIONS` request with when no route
 * takes it.
 */
export function simHttpApiPreflightResponse(
  cors: SimHttpApiCors,
  request: Request,
): Response {
  return simHttpApiCorsResponse(
    cors,
    request,
    new Response(null, { status: 204 }),
  );
}
