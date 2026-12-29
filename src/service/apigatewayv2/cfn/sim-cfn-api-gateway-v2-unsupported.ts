/**
 * The Resource types only a WebSocket API has. No template deploys one here.
 */
const webSocketResourceTypeNames = new Set([
  "Model",
  "RouteResponse",
  "IntegrationResponse",
]);

/**
 * Say why a Resource type is unsupported when there is more to say than that
 * nothing creates it yet.
 */
export function simCfnApiGatewayV2UnsupportedReason(
  resourceTypeName: string,
): string {
  if (webSocketResourceTypeNames.has(resourceTypeName)) {
    return ", which belongs to a WebSocket API and is not simulated";
  }

  return "";
}
