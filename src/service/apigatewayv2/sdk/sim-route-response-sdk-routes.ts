import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type {
  SimCreateRouteResponseCommand,
  SimDeleteRouteResponseCommand,
  SimGetRouteResponsesCommand,
} from "../command/route/route-response.command.js";
import type { SimApiGatewayV2 } from "../sim-api-gateway-v2.js";

/**
 * The intercepted SDK Commands for the route responses of a WebSocket API.
 */
export function simRouteResponseSdkRoutes(
  simApiGatewayV2: SimApiGatewayV2,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "CreateRouteResponseCommand",
      async (command, context): Promise<unknown> =>
        await simApiGatewayV2.createRouteResponse(
          command as SimCreateRouteResponseCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetRouteResponsesCommand",
      async (command, context): Promise<unknown> =>
        await simApiGatewayV2.getRouteResponses(
          command as SimGetRouteResponsesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteRouteResponseCommand",
      async (command, context): Promise<unknown> =>
        await simApiGatewayV2.deleteRouteResponse(
          command as SimDeleteRouteResponseCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
