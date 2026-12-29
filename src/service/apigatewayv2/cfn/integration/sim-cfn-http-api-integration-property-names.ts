import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * The AWS::ApiGatewayV2::Integration properties this simulation deploys.
 *
 * `ParameterMapping`, `TimeoutInMillis`, `CredentialsArn` and the rest are left
 * out. A template carrying one has it recorded, and the integration is created
 * without it.
 */
const simulatedProperties = [
  "ApiId",
  "IntegrationType",
  "IntegrationUri",
  "PayloadFormatVersion",
  "Description",
];

/**
 * The properties an `HTTP_PROXY` integration is created with as well. A Lambda
 * proxy integration carrying one has it recorded.
 */
const simulatedHttpProperties = [
  ...simulatedProperties,
  "IntegrationMethod",
  "ConnectionType",
];

/**
 * Whether a template declares an `HTTP_PROXY` integration.
 */
export function isSimCfnHttpProxyIntegration(
  properties: SimCfnTemplateValueRecord,
): boolean {
  return properties["IntegrationType"] === "HTTP_PROXY";
}

/**
 * The properties simulated for the type of integration a template declares.
 */
export function simCfnHttpApiIntegrationPropertyNames(
  properties: SimCfnTemplateValueRecord,
): readonly string[] {
  if (isSimCfnHttpProxyIntegration(properties)) {
    return simulatedHttpProperties;
  }

  return simulatedProperties;
}
