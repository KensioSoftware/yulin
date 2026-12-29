import type { SimApiGatewayV2RequestOptions } from "../sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import { SimWebSocketApiUpdateCommand } from "../../websocket/command/sim-web-socket-api-update-command.js";
import type { SimHttpApiAccess } from "../sim-http-api-access.js";
import type {
  SimDeleteCorsConfigurationCommand,
  SimDeleteCorsConfigurationCommandOutput,
  SimUpdateApiCommand,
  SimUpdateApiCommandOutput,
} from "./api.command.js";
import { simHttpApiCorsInput } from "./sim-http-api-cors-input.js";

const acceptedUpdateApiOptions = [
  "ApiId",
  "Name",
  "Description",
  "DisableExecuteApiEndpoint",
  "CorsConfiguration",
];

/**
 * The commands changing an API that already exists.
 */
export class SimHttpApiUpdateCommands {
  readonly #access: SimHttpApiAccess;
  readonly #webSocketApis: SimWebSocketApiUpdateCommand;

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
    this.#webSocketApis = new SimWebSocketApiUpdateCommand(properties);
  }

  /**
   * Handle an UpdateApi command.
   *
   * A member the command leaves out keeps the value the API has. A
   * `CorsConfiguration` replaces the whole of the one before it.
   */
  updateApi(
    command: SimUpdateApiCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimUpdateApiCommandOutput {
    const { input } = command;
    const webSocketApi = this.#access.webSocketApi(input.ApiId);

    if (webSocketApi !== undefined) {
      return this.#webSocketApis.updateApi(webSocketApi, input, options);
    }

    const unsimulated = new SimApiGatewayV2UnsimulatedInput("UpdateApi");
    unsimulated.refuseUnaccepted(input, acceptedUpdateApiOptions);
    const apiId = unsimulated.require("ApiId", input.ApiId);
    const name =
      input.Name === undefined
        ? undefined
        : unsimulated.require("Name", input.Name);
    const cors = simHttpApiCorsInput(input.CorsConfiguration, unsimulated);

    const api = this.#access.httpApi(
      { method: "PATCH", apiId, caller: options?.caller },
      "this update",
    );
    api.update({
      name,
      description: input.Description,
      disableExecuteApiEndpoint: input.DisableExecuteApiEndpoint,
      cors,
    });

    return { ...api.view(), $metadata: {} };
  }

  /**
   * Handle a DeleteCorsConfiguration command, which leaves the API answering
   * cross-origin requests with whatever its integrations return.
   */
  deleteCorsConfiguration(
    command: SimDeleteCorsConfigurationCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimDeleteCorsConfigurationCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "DeleteCorsConfiguration",
    );
    unsimulated.refuseUnaccepted(command.input, ["ApiId"]);
    const apiId = unsimulated.require("ApiId", command.input.ApiId);

    const api = this.#access.httpApi(
      {
        method: "DELETE",
        apiId,
        childPath: "/cors",
        caller: options?.caller,
      },
      "a CORS configuration",
    );
    api.removeCors();

    return { $metadata: {} };
  }
}
