import { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import { SimHttpApiIntegration } from "../../api/integration/sim-http-api-integration.js";
import type {
  SimCreateIntegrationCommandInput,
  SimCreateIntegrationCommandOutput,
} from "../../command/integration/integration.command.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

const acceptedOptions = [
  "ApiId",
  "IntegrationType",
  "IntegrationMethod",
  "IntegrationUri",
  "ConnectionType",
  "PayloadFormatVersion",
  "Description",
];

/**
 * The half of CreateIntegration that makes a WebSocket API integration.
 */
export class SimWebSocketIntegrationCommand {
  readonly #access: SimHttpApiAccess;

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
  }

  /**
   * Handle a CreateIntegration command naming a WebSocket API.
   *
   * `PayloadFormatVersion` is required for an HTTP API and optional here. The
   * event a WebSocket handler receives has one shape.
   */
  createIntegration(
    api: SimWebSocketApi,
    input: SimCreateIntegrationCommandInput,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateIntegrationCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput(
      "CreateIntegration",
    );
    unsimulated.require("IntegrationType", input.IntegrationType);
    unsimulated.refuseUnless(
      "IntegrationType",
      input.IntegrationType,
      "AWS_PROXY",
      "a WebSocket API is simulated with Lambda proxy integrations",
    );
    unsimulated.refuseUnaccepted(input, acceptedOptions);
    unsimulated.refuseUnless(
      "ConnectionType",
      input.ConnectionType,
      "INTERNET",
      "a private integration through a VPC link is not simulated",
    );
    unsimulated.refuseUnlessOneOf(
      "IntegrationMethod",
      input.IntegrationMethod,
      ["POST"],
      "a Lambda function is invoked with POST",
    );
    unsimulated.refuseUnless(
      "PayloadFormatVersion",
      input.PayloadFormatVersion,
      "1.0",
      "a WebSocket API sends its own event format",
    );
    const target = SimHttpApiLambdaUri.parse(
      unsimulated.require("IntegrationUri", input.IntegrationUri),
    );

    this.#access.authorize({
      method: "POST",
      apiId: api.apiId,
      childPath: "/integrations",
      caller: options?.caller,
    });

    const integration = new SimHttpApiIntegration({
      integrationId: api.integrations.allocateId(),
      target,
      payloadFormatVersion: "1.0",
      integrationMethod: "POST",
      description: input.Description,
    });
    api.integrations.add(integration);

    return { ...integration.view(), $metadata: {} };
  }
}
