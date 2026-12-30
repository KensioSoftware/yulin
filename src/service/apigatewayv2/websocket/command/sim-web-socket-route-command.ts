import type {
  SimCreateRouteCommandInput,
  SimCreateRouteCommandOutput,
} from "../../command/route/route.command.js";
import { SimHttpApiRouteTarget } from "../../command/route/sim-http-api-route-target.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Conflict,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import { simWebSocketDefaultResponseKey } from "../route/response/sim-web-socket-route-response.js";
import {
  SimWebSocketRoute,
  simWebSocketRouteKey,
} from "../route/sim-web-socket-route.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { SimWebSocketRouteAuthorizationInput } from "./sim-web-socket-route-authorization-input.js";

const acceptedCreateRouteOptions = [
  "ApiId",
  "RouteKey",
  "Target",
  "AuthorizationType",
  "AuthorizerId",
  "RouteResponseSelectionExpression",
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
    unsimulated.refuseUnaccepted(input, acceptedCreateRouteOptions);
    const routeKey = simWebSocketRouteKey(
      unsimulated.require("RouteKey", input.RouteKey),
    );
    const responseSelection = this.#responseSelection(input);
    const authorization = new SimWebSocketRouteAuthorizationInput(input);
    const authorizationType = authorization.type(routeKey);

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
      authorizationType,
      authorizerId: authorization.authorizerId(api, authorizationType),
      routeResponseSelectionExpression: responseSelection,
    });
    api.routes.add(route);

    return { ...route.view(), $metadata: {} };
  }

  /**
   * Read the expression that picks a route response. API Gateway takes one
   * value.
   */
  #responseSelection(input: SimCreateRouteCommandInput): string | undefined {
    const expression = input.RouteResponseSelectionExpression;

    if (
      expression !== undefined &&
      expression !== simWebSocketDefaultResponseKey
    ) {
      throw new SimApiGatewayV2BadRequest(
        `CreateRoute RouteResponseSelectionExpression '${expression}' is not ` +
          `one API Gateway takes: the only expression is $default`,
      );
    }

    return expression;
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
