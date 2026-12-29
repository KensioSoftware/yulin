import type {
  SimCreateRouteCommandInput,
  SimCreateRouteCommandOutput,
} from "../../command/route/route.command.js";
import { SimHttpApiRouteTarget } from "../../command/route/sim-http-api-route-target.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import {
  SimApiGatewayV2Conflict,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import {
  SimWebSocketRoute,
  simWebSocketRouteKey,
} from "../route/sim-web-socket-route.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

const acceptedCreateRouteOptions = [
  "ApiId",
  "RouteKey",
  "Target",
  "AuthorizationType",
];

/**
 * The half of CreateRoute that makes a WebSocket API route.
 */
export class SimWebSocketRouteCommand {
  readonly #access: SimHttpApiAccess;
  readonly #routeTarget = new SimHttpApiRouteTarget();

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
  }

  /**
   * Handle a CreateRoute command naming a WebSocket API.
   */
  createRoute(
    api: SimWebSocketApi,
    input: SimCreateRouteCommandInput,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateRouteCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("CreateRoute");
    unsimulated.refuseUnless(
      "AuthorizationType",
      input.AuthorizationType,
      "NONE",
      "authorizing a WebSocket connection is not simulated",
    );
    unsimulated.refuseUnaccepted(input, acceptedCreateRouteOptions);
    const routeKey = simWebSocketRouteKey(
      unsimulated.require("RouteKey", input.RouteKey),
    );

    this.#access.authorize({
      method: "POST",
      apiId: api.apiId,
      childPath: "/routes",
      caller: options?.caller,
    });

    if (api.routes.findByKey(routeKey) !== undefined) {
      throw new SimApiGatewayV2Conflict(
        `API ${api.apiId} already has a route for ${routeKey}`,
      );
    }

    const route = new SimWebSocketRoute({
      routeId: api.routes.allocateId(),
      routeKey,
      integrationId: this.#routeTarget.integrationId(
        api,
        this.#target(input.Target),
      ),
    });
    api.routes.add(route);

    return { ...route.view(), $metadata: {} };
  }

  /**
   * Require the integration behind the route. AWS lets a WebSocket route be
   * created before it has one.
   */
  #target(target: string | undefined): string {
    if (target === undefined) {
      throw new SimApiGatewayV2Unsimulated(
        "CreateRoute without a Target is not simulated: create the " +
          "integration first and name it as integrations/<integration-id>",
      );
    }

    return target;
  }
}
