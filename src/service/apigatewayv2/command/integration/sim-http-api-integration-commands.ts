import { SimHttpApiIntegration } from "../../api/integration/sim-http-api-integration.js";
import type { SimApiGatewayV2RequestOptions } from "../sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import { simHttpApiPayloadFormatVersion } from "../sim-http-api-payload-format-version.js";
import { SimWebSocketIntegrationCommand } from "../../websocket/command/sim-web-socket-integration-command.js";
import type { SimHttpApiAccess } from "../sim-http-api-access.js";
import { SimApiGatewayV2NotFound } from "../../error/sim-api-gateway-v2.error.js";
import type {
  SimCreateIntegrationCommand,
  SimCreateIntegrationCommandOutput,
  SimDeleteIntegrationCommand,
  SimDeleteIntegrationCommandOutput,
  SimGetIntegrationsCommand,
  SimGetIntegrationsCommandOutput,
} from "./integration.command.js";
import { checkSimHttpApiIntegrationOptions } from "./sim-http-api-integration-options.js";
import { simHttpApiIntegrationTarget } from "./sim-http-api-integration-target-input.js";

const integrationsPath = "/integrations";

interface SimHttpApiIntegrationCommandsProperties {
  readonly access: SimHttpApiAccess;
}

/**
 * The commands addressing the integrations of an API.
 */
export class SimHttpApiIntegrationCommands {
  private readonly access: SimHttpApiAccess;
  private readonly webSocketIntegrations: SimWebSocketIntegrationCommand;

  constructor(properties: SimHttpApiIntegrationCommandsProperties) {
    this.access = properties.access;
    this.webSocketIntegrations = new SimWebSocketIntegrationCommand(properties);
  }

  /**
   * Handle a CreateIntegration command.
   */
  createIntegration(
    command: SimCreateIntegrationCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateIntegrationCommandOutput {
    const { input } = command;
    const webSocketApi = this.access.webSocketApi(input.ApiId);

    if (webSocketApi !== undefined) {
      return this.webSocketIntegrations.createIntegration(
        webSocketApi,
        input,
        options,
      );
    }

    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "CreateIntegration",
    );
    const apiId = unsimulated.require("ApiId", input.ApiId);
    checkSimHttpApiIntegrationOptions(unsimulated, input);
    // Real API Gateway requires the payload format on an HTTP API and has no
    // default for it.
    const payloadFormatVersion = simHttpApiPayloadFormatVersion(
      "CreateIntegration PayloadFormatVersion",
      unsimulated.require("PayloadFormatVersion", input.PayloadFormatVersion),
    );

    const api = this.access.api({
      method: "POST",
      apiId,
      childPath: integrationsPath,
      caller: options?.caller,
    });

    const integration = new SimHttpApiIntegration({
      integrationId: api.integrations.allocateId(),
      target: simHttpApiIntegrationTarget(unsimulated, input),
      payloadFormatVersion,
      description: input.Description,
    });
    api.integrations.add(integration);

    return { ...integration.view(), $metadata: {} };
  }

  /**
   * Handle a GetIntegrations command.
   */
  getIntegrations(
    command: SimGetIntegrationsCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimGetIntegrationsCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("GetIntegrations");
    unsimulated.refusePaging(command.input);
    unsimulated.refuseUnaccepted(command.input, ["ApiId"]);
    const apiId = unsimulated.require("ApiId", command.input.ApiId);

    const api = this.access.api({
      method: "GET",
      apiId,
      childPath: integrationsPath,
      caller: options?.caller,
    });

    return {
      Items: api.integrations.list().map((integration) => integration.view()),
      $metadata: {},
    };
  }

  /**
   * Handle a DeleteIntegration command.
   *
   * An integration a route still points at is refused, which is what real API
   * Gateway does. The API says so, since the rule is about how its routes and
   * its integrations relate.
   */
  deleteIntegration(
    command: SimDeleteIntegrationCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimDeleteIntegrationCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "DeleteIntegration",
    );
    unsimulated.refuseUnaccepted(command.input, ["ApiId", "IntegrationId"]);
    const apiId = unsimulated.require("ApiId", command.input.ApiId);
    const integrationId = unsimulated.require(
      "IntegrationId",
      command.input.IntegrationId,
    );

    const api = this.access.api({
      method: "DELETE",
      apiId,
      childPath: `${integrationsPath}/${integrationId}`,
      caller: options?.caller,
    });
    const integration = api.integrations.find(integrationId);

    if (integration === undefined) {
      throw new SimApiGatewayV2NotFound(
        `No integration with id ${integrationId} on API ${apiId}`,
      );
    }

    api.assertIntegrationDeletable(integration.integrationId);
    api.integrations.remove(integration.integrationId);

    return { $metadata: {} };
  }
}
