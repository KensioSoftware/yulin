import type { SimApiGatewayV2Method } from "../../command/authorize/sim-api-gateway-v2-authorizer.js";
import type {
  SimCreateRouteResponseCommand,
  SimCreateRouteResponseCommandOutput,
  SimDeleteRouteResponseCommand,
  SimDeleteRouteResponseCommandOutput,
  SimGetRouteResponsesCommand,
  SimGetRouteResponsesCommandOutput,
} from "../../command/route/route-response.command.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Conflict,
  SimApiGatewayV2NotFound,
} from "../../error/sim-api-gateway-v2.error.js";
import {
  simWebSocketDefaultResponseKey,
  SimWebSocketRouteResponse,
} from "../route/response/sim-web-socket-route-response.js";
import type { SimWebSocketRoute } from "../route/sim-web-socket-route.js";
import { SimWebSocketApi } from "../sim-web-socket-api.js";

interface SimWebSocketRouteResponseTarget {
  readonly ApiId?: string | undefined;
  readonly RouteId?: string | undefined;
}

/**
 * The commands addressing the route responses of a WebSocket API's routes.
 */
export class SimWebSocketRouteResponseCommands {
  readonly #access: SimHttpApiAccess;

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
  }

  /**
   * Handle a CreateRouteResponse command.
   */
  createRouteResponse(
    command: SimCreateRouteResponseCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateRouteResponseCommandOutput {
    const { input } = command;
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "CreateRouteResponse",
    );
    unsimulated.refuseUnaccepted(input, [
      "ApiId",
      "RouteId",
      "RouteResponseKey",
    ]);
    const key = unsimulated.require("RouteResponseKey", input.RouteResponseKey);

    if (key !== simWebSocketDefaultResponseKey) {
      throw new SimApiGatewayV2BadRequest(
        `CreateRouteResponse RouteResponseKey '${key}' is not a route ` +
          `response key: API Gateway takes $default only`,
      );
    }

    const route = this.#route(unsimulated, input, "POST", options);

    if (route.response !== undefined) {
      throw new SimApiGatewayV2Conflict(
        `Route ${route.routeId} already has a route response for ${key}`,
      );
    }

    route.response = new SimWebSocketRouteResponse();

    return { ...route.response.view(), $metadata: {} };
  }

  /**
   * Handle a GetRouteResponses command.
   */
  getRouteResponses(
    command: SimGetRouteResponsesCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimGetRouteResponsesCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "GetRouteResponses",
    );
    unsimulated.refusePaging(command.input);
    unsimulated.refuseUnaccepted(command.input, ["ApiId", "RouteId"]);
    const { response } = this.#route(
      unsimulated,
      command.input,
      "GET",
      options,
    );

    return {
      Items: response === undefined ? [] : [response.view()],
      $metadata: {},
    };
  }

  /**
   * Handle a DeleteRouteResponse command. The route goes back to being
   * one-way.
   */
  deleteRouteResponse(
    command: SimDeleteRouteResponseCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimDeleteRouteResponseCommandOutput {
    const { input } = command;
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "DeleteRouteResponse",
    );
    unsimulated.refuseUnaccepted(input, [
      "ApiId",
      "RouteId",
      "RouteResponseId",
    ]);
    const routeResponseId = unsimulated.require(
      "RouteResponseId",
      input.RouteResponseId,
    );
    const route = this.#route(
      unsimulated,
      input,
      "DELETE",
      options,
      `/${routeResponseId}`,
    );

    if (route.response?.view().RouteResponseId !== routeResponseId) {
      throw new SimApiGatewayV2NotFound(
        `No route response with id ${routeResponseId} on route ${route.routeId}`,
      );
    }

    route.response = undefined;

    return { $metadata: {} };
  }

  /**
   * Find the route a command names, once the caller is allowed to address its
   * responses.
   */
  #route(
    unsimulated: SimApiGatewayV2UnsimulatedInput,
    input: SimWebSocketRouteResponseTarget,
    method: SimApiGatewayV2Method,
    options: SimApiGatewayV2RequestOptions | undefined,
    responsePath = "",
  ): SimWebSocketRoute {
    const apiId = unsimulated.require("ApiId", input.ApiId);
    const routeId = unsimulated.require("RouteId", input.RouteId);
    const api = this.#access.api({
      method,
      apiId,
      childPath: `/routes/${routeId}/routeresponses${responsePath}`,
      caller: options?.caller,
    });

    if (!(api instanceof SimWebSocketApi)) {
      throw new SimApiGatewayV2BadRequest(
        `API ${apiId} is an HTTP API, and only a WebSocket API route has ` +
          `route responses`,
      );
    }

    const route = api.routes.find(routeId);

    if (route === undefined) {
      throw new SimApiGatewayV2NotFound(
        `No route with id ${routeId} on API ${apiId}`,
      );
    }

    return route;
  }
}
