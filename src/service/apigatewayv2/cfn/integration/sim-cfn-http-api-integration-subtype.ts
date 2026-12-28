import { SimApiGatewayV2Unsimulated } from "../../error/sim-api-gateway-v2.error.js";

/**
 * Refuse an integration with an `IntegrationSubtype`, which names the AWS
 * service action it calls.
 */
export function refuseSimCfnIntegrationSubtype(
  subtype: string | undefined,
): void {
  if (subtype !== undefined) {
    throw new SimApiGatewayV2Unsimulated(
      `IntegrationSubtype ${subtype} calls an AWS service, and only Lambda ` +
        `proxy and HTTP proxy integrations are simulated`,
    );
  }
}
