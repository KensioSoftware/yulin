import type {
  SimHttpApiAuthorizationType,
  SimHttpApiRoute,
} from "./sim-http-api-route.js";

/**
 * Minimal structural route view, as the Create and Get commands return.
 *
 * The two authorization fields are absent on a route that authorizes nobody,
 * rather than reported as an empty id and an empty list.
 */
export interface SimHttpApiRouteView {
  RouteId: string;
  RouteKey: string;
  Target: string;
  AuthorizationType: SimHttpApiAuthorizationType;
  AuthorizerId?: string;
  AuthorizationScopes?: string[];
  /** Reported for a WebSocket API route that was given one. */
  RouteResponseSelectionExpression?: string;
}

/**
 * Get the AWS-like view of one route.
 */
export function simHttpApiRouteView(
  route: SimHttpApiRoute,
): SimHttpApiRouteView {
  const view: SimHttpApiRouteView = {
    RouteId: route.routeId,
    RouteKey: route.routeKey,
    Target: route.target,
    AuthorizationType: route.authorizationType,
    ...(route.authorizerId !== undefined && {
      AuthorizerId: route.authorizerId,
    }),
    ...(!route.authorizationScopes.isEmpty && {
      AuthorizationScopes: [...route.authorizationScopes.values],
    }),
  };

  return view;
}
