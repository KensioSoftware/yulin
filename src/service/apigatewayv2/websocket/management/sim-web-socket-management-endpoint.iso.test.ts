import {
  ApiGatewayManagementApiClient,
  GetConnectionCommand,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimSdk } from "../../../../sdk/sim-sdk.js";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  type SimWebSocketConnectedClient,
  simWebSocketConnectedClientFactory,
} from "../connection/sim-web-socket-connected-client.factory.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("The endpoint of an intercepted management API client", () => {
  /** An API with one client connected to it. */
  async function chat(
    simAws: SimAws,
  ): Promise<SimWebSocketConnectedClient & { readonly api: SimWebSocketApi }> {
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    return {
      api,
      ...(await simWebSocketConnectedClientFactory.make({}, { simAws, api })),
    };
  }

  function clientOf(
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

  it("reaches the API its endpoint names, whatever Region the client has", async () => {
    // Given an API outside the default Region, and a client configured for
    // another Region again
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    using simSdk = new SimSdk({ simAws });
    const { api, socket, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);

    // When it posts to a connection of that API
    await client.send(
      new PostToConnectionCommand({ ConnectionId: connectionId, Data: "hi" }),
    );

    // Then the client of that API receives it
    expect(socket.messages).toStrictEqual(["hi"]);
  });

  it.each([
    ["a stage the API does not have", "/live"],
    ["no stage", ""],
    ["the path of a connection", "/dev/@connections"],
  ])("refuses an endpoint naming %s", async (_name, path) => {
    // Given a client whose endpoint reaches no stage
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}${path}`);

    // When it addresses a connection
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: connectionId })),
    );

    // Then it is refused, and told what an endpoint looks like
    assertIdentical(error.name, "ForbiddenException");
    assertStringIncludes(error.message, "amazonaws.com/<stage>");
  });

  it("refuses the endpoint of an API that has disabled it", async () => {
    // Given an API that disabled its endpoint after a client connected
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);
    await simAws.apiGatewayV2().updateApi({
      input: { ApiId: api.apiId, DisableExecuteApiEndpoint: true },
    });

    // When the connection is addressed there
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: connectionId })),
    );

    // Then nothing is served there
    assertIdentical(error.name, "ForbiddenException");
  });

  it("explains a client given no endpoint", async () => {
    // Given a management client with no endpoint
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayManagementApiClient({ region: "us-east-1" });
    simSdk.intercept(client);

    // When it addresses a connection
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: "abc=" })),
    );

    // Then the error says which API is missing
    assertIdentical(error.name, "SimSdkInvalidClientError");
    assertStringIncludes(error.message, "needs the endpoint of the WebSocket");
  });

  it("explains an endpoint that is not an API's", async () => {
    // Given a client pointed at some other host
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = clientOf(simSdk, "https://chat.example.com/dev");

    // When it addresses a connection
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: "abc=" })),
    );

    // Then the error names the host
    assertIdentical(error.name, "SimSdkInvalidClientError");
    assertStringIncludes(error.message, "chat.example.com");
  });
});
