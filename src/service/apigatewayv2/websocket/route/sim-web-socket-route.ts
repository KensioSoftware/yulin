import type { SimHttpApiIntegrationId } from "../../api/integration/sim-http-api-integration.js";
import type { SimHttpApiRouteView } from "../../api/route/sim-http-api-route-view.js";
import type { SimHttpApiRouteId } from "../../api/route/sim-http-api-route.js";
import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";

export const simWebSocketConnectRouteKey = "$connect";
export const simWebSocketDisconnectRouteKey = "$disconnect";
export const simWebSocketDefaultRouteKey = "$default";

const predefinedRouteKeys = new Set([
  simWebSocketConnectRouteKey,
  simWebSocketDisconnectRouteKey,
  simWebSocketDefaultRouteKey,
]);

/**
 * Read a WebSocket route key, refusing one starting with `$` that is not a
 * predefined key. AWS reserves the prefix for those three.
 */
export function simWebSocketRouteKey(routeKey: string): string {
  if (routeKey.startsWith("$") && !predefinedRouteKeys.has(routeKey)) {
    throw new SimApiGatewayV2BadRequest(
      `Route key '${routeKey}' is not a WebSocket route key: a key starting ` +
        `with $ is one of ${[...predefinedRouteKeys].join(", ")}`,
    );
  }

  return routeKey;
}

interface SimWebSocketRouteProperties {
  readonly routeId: SimHttpApiRouteId;
  readonly routeKey: string;
  readonly integrationId: SimHttpApiIntegrationId;
}

/**
 * A simulated WebSocket API route: a route key, and the integration that
 * handles what it matches.
 */
export class SimWebSocketRoute {
  public readonly routeId: SimHttpApiRouteId;
  public readonly routeKey: string;
  public readonly integrationId: SimHttpApiIntegrationId;

  constructor(properties: SimWebSocketRouteProperties) {
    this.routeId = properties.routeId;
    this.routeKey = properties.routeKey;
    this.integrationId = properties.integrationId;
  }

  /**
   * Get the AWS-like view of this route.
   */
  view(): SimHttpApiRouteView {
    return {
      RouteId: this.routeId,
      RouteKey: this.routeKey,
      Target: `integrations/${this.integrationId}`,
      AuthorizationType: "NONE",
    };
  }
}
