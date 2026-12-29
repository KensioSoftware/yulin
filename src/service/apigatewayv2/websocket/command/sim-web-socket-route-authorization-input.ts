import type { SimHttpApiAuthorizerId } from "../../api/authorizer/sim-http-api-authorizer.js";
import type { SimCreateRouteCommandInput } from "../../command/route/route.command.js";
import { SimHttpApiRouteAuthorizerInput } from "../../command/route/sim-http-api-route-authorizer-input.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import {
  simWebSocketConnectRouteKey,
  type SimWebSocketAuthorizationType,
} from "../route/sim-web-socket-route.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

const authorizationTypes: readonly SimWebSocketAuthorizationType[] = [
  "NONE",
  "AWS_IAM",
  "CUSTOM",
];

/**
 * Reads how a WebSocket API route authorizes clients.
 */
export class SimWebSocketRouteAuthorizationInput {
  readonly #input: SimCreateRouteCommandInput;

  constructor(input: SimCreateRouteCommandInput) {
    this.#input = input;
  }

  /**
   * The authorization type of the route. AWS takes one on `$connect` alone,
   * and never takes `JWT`.
   */
  type(routeKey: string): SimWebSocketAuthorizationType {
    const { AuthorizationType: asked = "NONE", AuthorizerId } = this.#input;
    const type = authorizationTypes.find((one) => one === asked);

    if (asked === "JWT") {
      throw new SimApiGatewayV2BadRequest(
        "Currently, JWT authorization type is restricted to APIs with a " +
          "protocol type of HTTP",
      );
    }

    if (type === undefined) {
      throw new SimApiGatewayV2BadRequest(
        `CreateRoute AuthorizationType '${asked}' is not one a WebSocket ` +
          `API has: it is one of ${authorizationTypes.join(", ")}`,
      );
    }

    if (type !== "NONE" && routeKey !== simWebSocketConnectRouteKey) {
      throw new SimApiGatewayV2BadRequest(
        "Currently, authorization is restricted to the $connect route only",
      );
    }

    if (type !== "CUSTOM" && AuthorizerId !== undefined) {
      throw new SimApiGatewayV2Unsimulated(
        `CreateRoute AuthorizerId with an AuthorizationType of ${type} is ` +
          `not simulated: the authorizer would never be invoked`,
      );
    }

    return type;
  }

  /**
   * The id of the authorizer a `CUSTOM` route names.
   */
  authorizerId(
    api: SimWebSocketApi,
    type: SimWebSocketAuthorizationType,
  ): SimHttpApiAuthorizerId | undefined {
    return type === "CUSTOM"
      ? new SimHttpApiRouteAuthorizerInput({
          authorizationType: type,
          authorizerId: this.#input.AuthorizerId,
        }).read(api, "REQUEST")
      : undefined;
  }
}
