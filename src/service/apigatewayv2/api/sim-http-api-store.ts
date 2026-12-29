import { SimWebSocketApi } from "../websocket/sim-web-socket-api.js";
import type { SimApiGatewayV2Api } from "./sim-api-gateway-v2-api.js";
import { SimHttpApi } from "./sim-http-api.js";
import type { SimHttpApiId } from "./sim-http-api-id.js";

/**
 * The APIs of one Account and Region, of either protocol, keyed by id.
 *
 * An API has no unique name on real AWS: two APIs in one Account and Region
 * may share a name, and only the id tells them apart, so that is what this
 * stores them by.
 */
export class SimHttpApiStore {
  private readonly apis = new Map<SimHttpApiId, SimApiGatewayV2Api>();

  /**
   * Add an API to this scope.
   */
  add(api: SimApiGatewayV2Api): void {
    this.apis.set(api.apiId, api);
  }

  /**
   * Find an API of either protocol by id.
   */
  findAny(apiId: string): SimApiGatewayV2Api | undefined {
    return this.apis.get(apiId as SimHttpApiId);
  }

  /**
   * Find an HTTP API by id.
   */
  find(apiId: string): SimHttpApi | undefined {
    const api = this.findAny(apiId);

    return api instanceof SimHttpApi ? api : undefined;
  }

  /**
   * Find a WebSocket API by id.
   */
  findWebSocketApi(apiId: string): SimWebSocketApi | undefined {
    const api = this.findAny(apiId);

    return api instanceof SimWebSocketApi ? api : undefined;
  }

  /**
   * Forget an API, as DeleteApi does.
   */
  remove(apiId: SimHttpApiId): void {
    this.apis.delete(apiId);
  }

  /**
   * List every API in this scope, in the order they were created.
   */
  list(): SimApiGatewayV2Api[] {
    return this.apis.values().toArray();
  }
}
