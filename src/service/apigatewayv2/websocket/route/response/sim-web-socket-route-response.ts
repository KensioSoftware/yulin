import { faker } from "@faker-js/faker";

import type { Brand } from "../../../../../util/brand.type.js";

/**
 * The id API Gateway allocates for one route response.
 */
export type SimWebSocketRouteResponseId = Brand<
  string,
  "SimWebSocketRouteResponseId"
>;

/**
 * The one route response key, and the one route response selection expression,
 * that API Gateway takes.
 */
export const simWebSocketDefaultResponseKey = "$default";

/**
 * Minimal structural route response view, as the Create and Get commands
 * return.
 */
export interface SimWebSocketRouteResponseView {
  RouteResponseId: string;
  RouteResponseKey: string;
}

/**
 * What makes a WebSocket API route two-way. A route that has one sends its
 * integration's result back to the client that sent the message.
 */
export class SimWebSocketRouteResponse {
  public readonly routeResponseId = faker.helpers.fromRegExp(
    /[a-z0-9]{8}/,
  ) as SimWebSocketRouteResponseId;
  public readonly routeResponseKey = simWebSocketDefaultResponseKey;

  /**
   * Get the AWS-like view of this route response.
   */
  view(): SimWebSocketRouteResponseView {
    return {
      RouteResponseId: this.routeResponseId,
      RouteResponseKey: this.routeResponseKey,
    };
  }
}
