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
 * The properties an `HTTP_PROXY` integration, and any integration of a
 * WebSocket API, is created with as well. A Lambda proxy integration of an HTTP
 * API carrying one has it recorded.
 */
const simulatedMethodProperties = [
  ...simulatedProperties,
  "IntegrationMethod",
  "ConnectionType",
];

/**
 * Whether an integration is created with the method and connection type its
 * template declares.
 */
export function simCfnIntegrationTakesMethod(
  properties: SimCfnTemplateValueRecord,
  webSocket: boolean,
): boolean {
  return webSocket || properties["IntegrationType"] === "HTTP_PROXY";
}

/**
 * The properties simulated for an integration.
 */
export function simCfnHttpApiIntegrationPropertyNames(
  takesMethod: boolean,
): readonly string[] {
  return takesMethod ? simulatedMethodProperties : simulatedProperties;
}
