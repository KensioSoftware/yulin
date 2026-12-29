import {
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";
import { assertIdentical } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { bundleHandler } from "../../../../../../test/lambda/bundled-handler.js";
import { executionRoleArn } from "../../../../../../test/lambda/execution-role.js";
import { SimAwsHttp } from "../../../../../serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../../../../serve/http/web-socket/sim-aws-web-socket.js";
import { simWebSocketApiLambdaProxyFactory } from "../../../../apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../../aws/sim-aws.js";
import { makeLambdaCodeZip } from "../make-lambda-code-zip.js";

describe("sim Lambda vm code with a bundled management API client", () => {
  /**
   * A handler building its client from the event, as a deployed one does. It
   * replies to its caller, and closes the connection when it is told to.
   */
  const chatHandlerSource = `
import {
  ApiGatewayManagementApiClient,
  DeleteConnectionCommand,
  GetConnectionCommand,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";

export const handler = async (event) => {
  const { domainName, stage, connectionId } = event.requestContext;
  const client = new ApiGatewayManagementApiClient({
    endpoint: \`https://\${domainName}/\${stage}\`,
  });
  const ConnectionId = connectionId;

  if (event.body === "bye") {
    await client.send(new DeleteConnectionCommand({ ConnectionId }));

    return { statusCode: 200 };
  }

  const { Identity } = await client.send(
    new GetConnectionCommand({ ConnectionId }),
  );
  await client.send(
    new PostToConnectionCommand({
      ConnectionId,
      Data: \`\${event.body} from \${Identity.SourceIp}\`,
    }),
  );

  return { statusCode: 200 };
};
`;

  /** Connect to an API whose function runs the handler above as a Role. */
  async function connected(
    simAws: SimAws,
    action: string,
  ): Promise<SimAwsWebSocket> {
    const roleArn = await executionRoleArn(simAws, {
      roleName: "ChatRole",
      action,
      resource: "arn:aws:execute-api:*:*:*/@connections/*",
    });
    const api = await simWebSocketApiLambdaProxyFactory.make(
      { roleArn, functionName: "chat" },
      simAws,
    );
    await simAws.lambda().updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName: "chat",
        Handler: "index.handler",
      }),
    );
    const bundle = await bundleHandler(chatHandlerSource);
    await simAws.lambda().updateFunctionCode(
      new UpdateFunctionCodeCommand({
        FunctionName: "chat",
        ZipFile: makeLambdaCodeZip(bundle),
      }),
    );

    return await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );
  }

  it("replies to the client that called it, and closes its connection", async () => {
    // Given a function whose Role may manage connections
    const simAws = new SimAws();
    const socket = await connected(simAws, "execute-api:ManageConnections");

    // When a client says hello and then goodbye
    await socket.send("hello");
    await socket.send("bye");

    // Then it was sent a reply, and its connection was closed
    expect(socket.messages).toStrictEqual(["hello from 127.0.0.1"]);
    assertIdentical(socket.closed?.code, 1000);
    await simAws.backgroundTasksComplete();
  });

  it("is refused as its execution Role", async () => {
    // Given a function whose Role may only invoke APIs
    const simAws = new SimAws();
    const socket = await connected(simAws, "execute-api:Invoke");

    // When a client sends a message
    await socket.send("hello");

    // Then the handler failed, and the client was told so
    expect(
      socket.messages.map((text) => JSON.parse(text) as unknown),
    ).toStrictEqual([
      expect.objectContaining({ message: "Internal server error" }),
    ]);
    await simAws.backgroundTasksComplete();
  });
});
