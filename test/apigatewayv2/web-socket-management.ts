import { ApiGatewayManagementApiClient } from "@aws-sdk/client-apigatewaymanagementapi";

import type { SimSdk } from "../../src/sdk/sim-sdk.js";

/**
 * An intercepted management API client for the WebSocket API at an endpoint.
 */
export function managementClient(
  simSdk: SimSdk,
  endpoint: string,
): ApiGatewayManagementApiClient {
  const client = new ApiGatewayManagementApiClient({
    region: "us-east-1",
    endpoint,
  });
  simSdk.intercept(client);

  return client;
}
