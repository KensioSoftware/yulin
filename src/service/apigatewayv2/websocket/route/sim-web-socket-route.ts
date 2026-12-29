import type { SimHttpApiAuthorizerId } from "../../api/authorizer/sim-http-api-authorizer.js";
import type { SimHttpApiIntegrationId } from "../../api/integration/sim-http-api-integration.js";
import type { SimHttpApiRouteView } from "../../api/route/sim-http-api-route-view.js";
import type { SimHttpApiRouteId } from "../../api/route/sim-http-api-route.js";
import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import type { SimWebSocketRouteResponse } from "./response/sim-web-socket-route-response.js";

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

/**
 * What a client has to show to connect. Every route but `$connect` has `NONE`.
 */
export type SimWebSocketAuthorizationType = "NONE" | "AWS_IAM" | "CUSTOM";

interface SimWebSocketRouteProperties {
  readonly routeId: SimHttpApiRouteId;
  readonly routeKey: string;
  readonly integrationId: SimHttpApiIntegrationId;
  readonly authorizationType: SimWebSocketAuthorizationType;
  /** The authorizer of a route with the authorization type `CUSTOM`. */
  readonly authorizerId?: SimHttpApiAuthorizerId | undefined;
  readonly routeResponseSelectionExpression?: string | undefined;
}

/**
 * A simulated WebSocket API route: a route key, and the integration that
 * handles what it matches.
 */
export class SimWebSocketRoute {
  public readonly routeId: SimHttpApiRouteId;
  public readonly routeKey: string;
  public readonly integrationId: SimHttpApiIntegrationId;
  public readonly authorizationType: SimWebSocketAuthorizationType;
  public readonly authorizerId: SimHttpApiAuthorizerId | undefined;
  public readonly routeResponseSelectionExpression: string | undefined;

  /**
   * The route response that makes this route two-way, or undefined for a
   * one-way route.
   *
   * AWS says a route should have a `RouteResponseSelectionExpression` as well,
   * and its CLI example enables two-way communication without one. This
   * follows the example.
   */
  public response: SimWebSocketRouteResponse | undefined;

  constructor(properties: SimWebSocketRouteProperties) {
    this.routeId = properties.routeId;
    this.routeKey = properties.routeKey;
    this.integrationId = properties.integrationId;
    this.authorizationType = properties.authorizationType;
    this.authorizerId = properties.authorizerId;
    this.routeResponseSelectionExpression =
      properties.routeResponseSelectionExpression;
  }

  /**
   * Get the AWS-like view of this route.
   */
  view(): SimHttpApiRouteView {
    return {
      RouteId: this.routeId,
      RouteKey: this.routeKey,
      Target: `integrations/${this.integrationId}`,
      AuthorizationType: this.authorizationType,
      ...(this.authorizerId !== undefined && {
        AuthorizerId: this.authorizerId,
      }),
      ...(this.routeResponseSelectionExpression !== undefined && {
        RouteResponseSelectionExpression: this.routeResponseSelectionExpression,
      }),
    };
  }
}
