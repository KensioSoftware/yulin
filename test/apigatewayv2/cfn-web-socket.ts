/**
 * Helpers the WebSocket API CloudFormation test files share, for reading a
 * deployed API and connecting to it.
 */

import { assertNonNullable, assertTypeString } from "@kensio/smartass";

import { SimAwsHttp } from "../../src/serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../src/serve/http/web-socket/sim-aws-web-socket.js";
import type { SimWebSocketApi } from "../../src/service/apigatewayv2/websocket/sim-web-socket-api.js";
import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../src/service/cloudformation/stack/sim-cfn-deployed-stack.type.js";

/**
 * A resolved stack Output that is a string.
 */
export function stringOutput(stack: SimCfnDeployedStack, name: string): string {
  const value = stack.outputs.get(name)?.value;
  assertTypeString(value);

  return value;
}

/**
 * The WebSocket API a stack deployed as its `Api` Resource.
 */
export function deployedWebSocketApi(
  simAws: SimAws,
  stack: SimCfnDeployedStack,
): SimWebSocketApi {
  const api = simAws
    .apiGatewayV2()
    .findWebSocketApi(stringOutput(stack, "ApiId"));
  assertNonNullable(api);

  return api;
}

/**
 * Connect a client to a stage of the WebSocket API a stack deployed.
 */
export async function connectToStack(
  simAws: SimAws,
  stack: SimCfnDeployedStack,
  stageName = "dev",
): Promise<SimAwsWebSocket> {
  const { apiEndpoint } = deployedWebSocketApi(simAws, stack);

  return await new SimAwsHttp({ simAws }).connectWebSocket(
    `${apiEndpoint}/${stageName}`,
  );
}
