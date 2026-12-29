import {
  makeSimHttpApiRouteId,
  type SimHttpApiRouteId,
} from "../../api/route/sim-http-api-route.js";
import type { SimWebSocketRoute } from "./sim-web-socket-route.js";

/**
 * The routes of one WebSocket API, keyed by route key.
 */
export class SimWebSocketRouteStore {
  private readonly routes = new Map<string, SimWebSocketRoute>();

  /**
   * Allocate a route id this API is not already using.
   */
  allocateId(): SimHttpApiRouteId {
    let routeId = makeSimHttpApiRouteId();

    while (this.find(routeId) !== undefined) {
      /* v8 ignore next -- does not happen in practice */
      routeId = makeSimHttpApiRouteId();
    }

    return routeId;
  }

  /**
   * Add a route to this API.
   */
  add(route: SimWebSocketRoute): void {
    this.routes.set(route.routeKey, route);
  }

  /**
   * Find a route by the id the API allocated for it.
   */
  find(routeId: string): SimWebSocketRoute | undefined {
    return this.list().find((route) => String(route.routeId) === routeId);
  }

  /**
   * Find the route holding a route key.
   */
  findByKey(routeKey: string): SimWebSocketRoute | undefined {
    return this.routes.get(routeKey);
  }

  /**
   * List the routes handing their events to one integration.
   */
  findByIntegrationId(integrationId: string): SimWebSocketRoute[] {
    return this.list().filter(
      (route) => String(route.integrationId) === integrationId,
    );
  }

  /**
   * Forget a deleted route, and say whether this API had it.
   */
  remove(routeId: string): boolean {
    const route = this.find(routeId);

    return route !== undefined && this.routes.delete(route.routeKey);
  }

  /**
   * List every route of this API, in the order they were created.
   */
  list(): SimWebSocketRoute[] {
    return this.routes.values().toArray();
  }
}
