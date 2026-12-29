import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApi } from "../api/sim-http-api.js";
import type { SimApiGatewayV2 } from "../sim-api-gateway-v2.js";
import type { SimWebSocketApi } from "../websocket/sim-web-socket-api.js";

/**
 * Find an API of either protocol, to read back what a command made on it.
 */
export function simCfnFindApi(
  apiGatewayV2: SimApiGatewayV2,
  apiId: string,
): SimHttpApi | SimWebSocketApi | undefined {
  return apiGatewayV2.findApi(apiId) ?? apiGatewayV2.findWebSocketApi(apiId);
}

/**
 * Find the WebSocket API a Resource belongs to.
 *
 * The properties simulated for a route, an integration and a stage depend on
 * the protocol of the API behind their `ApiId`.
 */
export function simCfnWebSocketApi(
  apiGatewayV2: SimApiGatewayV2,
  properties: SimCfnTemplateValueRecord,
): SimWebSocketApi | undefined {
  const apiId = properties["ApiId"];

  return typeof apiId === "string"
    ? apiGatewayV2.findWebSocketApi(apiId)
    : undefined;
}
