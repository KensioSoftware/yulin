import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimHttpApiStore } from "../../api/sim-http-api-store.js";
import type {
  SimCreateApiCommandInput,
  SimCreateApiCommandOutput,
} from "../../command/api/api.command.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import type { SimHttpApiRegistry } from "../../registry/sim-http-api-registry.js";
import { SimWebSocketRouteSelectionExpression } from "../route/sim-web-socket-route-selection-expression.js";
import { SimWebSocketApi } from "../sim-web-socket-api.js";
import { refuseSimWebSocketCors } from "./sim-web-socket-cors-refusal.js";

const acceptedCreateApiOptions = [
  "Name",
  "ProtocolType",
  "Description",
  "DisableExecuteApiEndpoint",
  "RouteSelectionExpression",
];

interface SimWebSocketApiCommandsProperties {
  readonly apis: SimHttpApiStore;
  readonly registry: SimHttpApiRegistry;
  readonly access: SimHttpApiAccess;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly background: BackgroundScheduler;
}

/**
 * The half of CreateApi that makes a WebSocket API.
 */
export class SimWebSocketApiCommands {
  readonly #properties: SimWebSocketApiCommandsProperties;

  constructor(properties: SimWebSocketApiCommandsProperties) {
    this.#properties = properties;
  }

  /**
   * Handle a CreateApi command asking for the WebSocket protocol.
   *
   * AWS requires the route selection expression here. An HTTP API has a fixed
   * one.
   */
  createApi(
    input: SimCreateApiCommandInput,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateApiCommandOutput {
    const { apis, registry, access, accountRegionScope, background } =
      this.#properties;
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("CreateApi");
    refuseSimWebSocketCors("CreateApi", input);
    unsimulated.refuseUnaccepted(input, acceptedCreateApiOptions);
    const name = unsimulated.require("Name", input.Name);
    const routeSelectionExpression = SimWebSocketRouteSelectionExpression.parse(
      unsimulated.require(
        "RouteSelectionExpression",
        input.RouteSelectionExpression,
      ),
    );

    access.authorizeCollection("POST", options?.caller);

    const api = new SimWebSocketApi({
      apiId: registry.allocateApiId(accountRegionScope.accountId),
      name,
      accountRegionScope,
      createdDate: background.now(),
      description: input.Description,
      disableExecuteApiEndpoint: input.DisableExecuteApiEndpoint,
      routeSelectionExpression,
      scheduler: background,
    });
    apis.add(api);

    return { ...api.view(), $metadata: {} };
  }
}
