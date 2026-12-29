import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimCreateRouteCommandOutput } from "../../command/route/route.command.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import {
  simWebSocketConnectRouteKey,
  type SimWebSocketAuthorizationType,
} from "./sim-web-socket-route.js";

interface SimWebSocketConnectRouteInput {
  readonly authorizationType: SimWebSocketAuthorizationType;
  readonly authorizerId: string | undefined;
}

/**
 * Creates the `$connect` route of a WebSocket API, onto the integration its
 * other routes have.
 */
export const simWebSocketConnectRouteFactory = new AsyncMappedFactory<
  SimWebSocketConnectRouteInput,
  SimCreateRouteCommandOutput,
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({ authorizationType: "NONE", authorizerId: undefined }),
  async ({ authorizationType, authorizerId }, { simAws, api }) => {
    const [integration] = api.integrations.list();

    return await simAws.apiGatewayV2().createRoute({
      input: {
        ApiId: api.apiId,
        RouteKey: simWebSocketConnectRouteKey,
        Target: `integrations/${integration?.integrationId ?? ""}`,
        AuthorizationType: authorizationType,
        AuthorizerId: authorizerId,
      },
    });
  },
);
