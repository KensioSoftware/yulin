import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import type { SimCreateIntegrationCommandInput } from "./integration.command.js";

const acceptedOptions = [
  "ApiId",
  "IntegrationType",
  "IntegrationUri",
  "IntegrationMethod",
  "ConnectionType",
  "PayloadFormatVersion",
  "Description",
];

/**
 * Refuse the options an `HTTP_PROXY` integration does not take, and the ones
 * it takes on AWS and not here.
 */
export function checkSimHttpApiHttpIntegrationOptions(
  unsimulated: SimApiGatewayV2UnsimulatedInput,
  input: SimCreateIntegrationCommandInput,
): void {
  unsimulated.refuseUnaccepted(input, acceptedOptions);
  unsimulated.refuseUnless(
    "ConnectionType",
    input.ConnectionType,
    "INTERNET",
    "a private integration through a VPC link is not simulated",
  );

  if (input.PayloadFormatVersion === "2.0") {
    throw new SimApiGatewayV2BadRequest(
      "CreateIntegration PayloadFormatVersion '2.0' is for a Lambda proxy " +
        "integration. An HTTP_PROXY integration takes '1.0'.",
    );
  }
}
