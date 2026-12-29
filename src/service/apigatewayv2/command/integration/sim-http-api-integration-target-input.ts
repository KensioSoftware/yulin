import { SimHttpApiHttpTarget } from "../../api/integration/sim-http-api-http-target.js";
import type { SimHttpApiIntegrationTarget } from "../../api/integration/sim-http-api-integration.js";
import { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import type { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import type { SimCreateIntegrationCommandInput } from "./integration.command.js";

/**
 * Read what a CreateIntegration input sends its requests to.
 */
export function simHttpApiIntegrationTarget(
  unsimulated: SimApiGatewayV2UnsimulatedInput,
  input: SimCreateIntegrationCommandInput,
): SimHttpApiIntegrationTarget {
  const uri = unsimulated.require("IntegrationUri", input.IntegrationUri);

  if (input.IntegrationType !== "HTTP_PROXY") {
    return SimHttpApiLambdaUri.parse(uri);
  }

  return SimHttpApiHttpTarget.parse(
    uri,
    unsimulated.require("IntegrationMethod", input.IntegrationMethod),
  );
}
