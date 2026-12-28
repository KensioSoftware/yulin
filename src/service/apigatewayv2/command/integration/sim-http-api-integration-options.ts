import type { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import type { SimCreateIntegrationCommandInput } from "./integration.command.js";
import { checkSimHttpApiHttpIntegrationOptions } from "./sim-http-api-http-integration-options.js";

const acceptedLambdaOptions = [
  "ApiId",
  "IntegrationType",
  "IntegrationUri",
  "PayloadFormatVersion",
  "Description",
];

/**
 * Refuse an integration type that is not simulated, and the options the type
 * does not take. Each type is checked against its own list.
 */
export function checkSimHttpApiIntegrationOptions(
  unsimulated: SimApiGatewayV2UnsimulatedInput,
  input: SimCreateIntegrationCommandInput,
): void {
  const type = unsimulated.require("IntegrationType", input.IntegrationType);
  unsimulated.refuseUnless(
    "IntegrationType",
    type,
    ["AWS_PROXY", "HTTP_PROXY"],
    "only Lambda proxy and HTTP proxy integrations are simulated",
  );

  if (type === "HTTP_PROXY") {
    checkSimHttpApiHttpIntegrationOptions(unsimulated, input);

    return;
  }

  unsimulated.refuseUnaccepted(input, acceptedLambdaOptions);
}
