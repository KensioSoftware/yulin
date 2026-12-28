import type { SimHttpApiCors } from "../api/cors/sim-http-api-cors.js";
import type { SimHttpApi } from "../api/sim-http-api.js";
import type { SimHttpApiServing } from "./sim-http-api-serving.js";

/**
 * What an HTTP API endpoint decided about one request before any of it ran.
 *
 * `refusedHost` is a request carrying a `Host` the API neither generated nor
 * has mapped, which real API Gateway answers 403 before the route's authorizer
 * sees it. It is what a viewer reaches through a CloudFront behaviour whose
 * cache key holds `host`, and what an API with `DisableExecuteApiEndpoint`
 * answers on its generated endpoint.
 *
 * `preflight` is an `OPTIONS` request no route takes, on an API with a CORS
 * configuration. The endpoint answers it without an authorizer or an
 * integration.
 */
export type SimHttpApiResolution =
  | { readonly kind: "served"; readonly serving: SimHttpApiServing }
  | { readonly kind: "preflight"; readonly cors: SimHttpApiCors }
  | { readonly kind: "notFound" }
  | { readonly kind: "refusedHost" };

/** The answer to a request nothing here serves. */
export const simHttpApiNotFound: SimHttpApiResolution = { kind: "notFound" };

/**
 * Resolve a request that reached a stage of an API and matched no route.
 */
export function simHttpApiUnrouted(
  httpApi: SimHttpApi,
  method: string,
): SimHttpApiResolution {
  if (method === "OPTIONS" && httpApi.cors !== undefined) {
    return { kind: "preflight", cors: httpApi.cors };
  }

  return simHttpApiNotFound;
}
