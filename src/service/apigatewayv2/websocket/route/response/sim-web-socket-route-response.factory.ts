import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../../../aws/sim-aws.js";
import type { SimCreateRouteResponseCommandOutput } from "../../../command/route/route-response.command.js";
import type { SimWebSocketApi } from "../../sim-web-socket-api.js";

interface SimWebSocketRouteResponseInput {
  readonly routeKey: string;
  readonly routeResponseKey: string;
}

/**
 * Creates a route response on a route of a WebSocket API, making it two-way.
 */
export const simWebSocketRouteResponseFactory = new AsyncMappedFactory<
  SimWebSocketRouteResponseInput,
  SimCreateRouteResponseCommandOutput,
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({ routeKey: "$default", routeResponseKey: "$default" }),
  async ({ routeKey, routeResponseKey }, { simAws, api }) =>
    await simAws.apiGatewayV2().createRouteResponse({
      input: {
        ApiId: api.apiId,
        RouteId: api.routes.findByKey(routeKey)?.routeId,
        RouteResponseKey: routeResponseKey,
      },
    }),
);
