import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimCreateRouteCommandOutput } from "../../command/route/route.command.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

interface SimWebSocketMockRouteInput {
  readonly routeKey: string;
}

/**
 * Creates a route of a WebSocket API onto a mock integration of its own.
 */
export const simWebSocketMockRouteFactory = new AsyncMappedFactory<
  SimWebSocketMockRouteInput,
  SimCreateRouteCommandOutput,
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({ routeKey: "ping" }),
  async ({ routeKey }, { simAws, api }) => {
    const { IntegrationId } = await simAws.apiGatewayV2().createIntegration({
      input: { ApiId: api.apiId, IntegrationType: "MOCK" },
    });

    return await simAws.apiGatewayV2().createRoute({
      input: {
        ApiId: api.apiId,
        RouteKey: routeKey,
        Target: `integrations/${IntegrationId}`,
      },
    });
  },
);
