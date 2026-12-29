import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";

/**
 * Refuse a CORS configuration, which AWS supports for HTTP APIs only.
 */
export function refuseSimWebSocketCors(
  operation: string,
  input: { readonly CorsConfiguration?: object | undefined },
): void {
  if (input.CorsConfiguration !== undefined) {
    throw new SimApiGatewayV2BadRequest(
      `${operation} CorsConfiguration is for HTTP APIs: a WebSocket API has ` +
        `no CORS configuration`,
    );
  }
}
