import type {
  SimUpdateApiCommandInput,
  SimUpdateApiCommandOutput,
} from "../../command/api/api.command.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import { SimWebSocketRouteSelectionExpression } from "../route/sim-web-socket-route-selection-expression.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { refuseSimWebSocketCors } from "./sim-web-socket-cors-refusal.js";

const acceptedUpdateApiOptions = [
  "ApiId",
  "Name",
  "Description",
  "DisableExecuteApiEndpoint",
  "RouteSelectionExpression",
];

/**
 * The half of UpdateApi that changes a WebSocket API.
 */
export class SimWebSocketApiUpdateCommand {
  readonly #access: SimHttpApiAccess;

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
  }

  /**
   * Handle an UpdateApi command naming a WebSocket API. A new expression
   * routes the next message on connections already open.
   */
  updateApi(
    api: SimWebSocketApi,
    input: SimUpdateApiCommandInput,
    options?: SimApiGatewayV2RequestOptions,
  ): SimUpdateApiCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("UpdateApi");
    refuseSimWebSocketCors("UpdateApi", input);
    unsimulated.refuseUnaccepted(input, acceptedUpdateApiOptions);
    const name =
      input.Name === undefined
        ? undefined
        : unsimulated.require("Name", input.Name);
    const routeSelectionExpression =
      input.RouteSelectionExpression === undefined
        ? undefined
        : SimWebSocketRouteSelectionExpression.parse(
            unsimulated.require(
              "RouteSelectionExpression",
              input.RouteSelectionExpression,
            ),
          );

    this.#access.authorize({
      method: "PATCH",
      apiId: api.apiId,
      caller: options?.caller,
    });
    api.update({
      name,
      description: input.Description,
      disableExecuteApiEndpoint: input.DisableExecuteApiEndpoint,
      routeSelectionExpression,
    });

    return { ...api.view(), $metadata: {} };
  }
}
