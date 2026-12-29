import {
  ApiGatewayManagementApiClient,
  DeleteConnectionCommand,
  GetConnectionCommand,
  PostToConnectionCommand,
  type PostToConnectionCommandInput,
} from "@aws-sdk/client-apigatewaymanagementapi";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { executionRoleArn } from "../../../../../test/lambda/execution-role.js";
import { SimSdk } from "../../../../sdk/sim-sdk.js";
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../../../serve/http/web-socket/sim-aws-web-socket.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimWebSocketEvent } from "../serve/sim-web-socket-event.type.js";
import { simWebSocketConnectedClientFactory } from "../connection/sim-web-socket-connected-client.factory.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Managing sim WebSocket connections with an intercepted SDK client", () => {
  interface Chat {
    readonly api: SimWebSocketApi;
    readonly events: SimWebSocketEvent[];
    readonly socket: SimAwsWebSocket;
    readonly connectionId: string;
  }

  /** An API recording its events, with one client connected to it. */
  async function chat(simAws: SimAws): Promise<Chat> {
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$default", "$disconnect"],
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    return {
      api,
      events,
      ...(await simWebSocketConnectedClientFactory.make(
        { userAgent: "chat-client/1.0" },
        { simAws, api },
      )),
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

  /** An execution Role allowed to manage every connection. */
  async function chatRoleArn(simAws: SimAws): Promise<string> {
    return await executionRoleArn(simAws, {
      roleName: "ChatRole",
      action: "execute-api:ManageConnections",
      resource: "arn:aws:execute-api:*:*:*/@connections/*",
    });
  }

  it("lets a handler reply to the client that called it", async () => {
    // Given a handler posting back to the connection a message came from
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        roleArn: await chatRoleArn(simAws),
        handler: async (event) => {
          const { domainName, stage, connectionId } = event.requestContext;
          const client = clientOf(simSdk, `https://${domainName}/${stage}`);
          await client.send(
            new PostToConnectionCommand({
              ConnectionId: connectionId,
              Data: "body" in event ? `echo ${event.body}` : "",
            }),
          );

          return { statusCode: 200 };
        },
      },
      simAws,
    );
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // When a client sends a message
    await socket.send("hello");

    // Then it has the reply once the route has finished
    expect(socket.messages).toStrictEqual(["echo hello"]);
  });

  it.each([
    ["text", (message: string): string => message],
    ["bytes", (message: string): Uint8Array => Buffer.from(message)],
  ])("posts %s to a connected client", async (_name, encode) => {
    // Given a connected client
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, socket, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);
    const message = `${faker.lorem.sentence()} ☕`;

    // When a message is posted to its connection
    await client.send(
      new PostToConnectionCommand({
        ConnectionId: connectionId,
        Data: encode(message),
      }),
    );

    // Then the client receives it as text
    expect(socket.messages).toStrictEqual([message]);
    assertTrue(socket.isOpen);
  });

  it("posts an empty message for a Command with no data", async () => {
    // Given a connected client
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, socket, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);

    // When a Command leaves its data out
    await client.send(
      new PostToConnectionCommand({
        ConnectionId: connectionId,
      } as PostToConnectionCommandInput),
    );

    // Then the client receives an empty message
    expect(socket.messages).toStrictEqual([""]);
  });

  it("describes a connection and when it was last active", async () => {
    // Given a client that connected at a known instant
    const connectedAt = new Date("2026-03-01T09:00:00.000Z");
    const simAws = new SimAws({ clock: new SimFixedClock(connectedAt) });
    using simSdk = new SimSdk({ simAws });
    const { api, socket, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);
    const get = new GetConnectionCommand({ ConnectionId: connectionId });
    const idle = await client.send(get);

    // When it sends a message a minute later, and is sent one a minute after
    await simAws.clock().advanceBy({ minutes: 1 });
    await socket.send("hello");
    const sent = await client.send(get);
    await simAws.clock().advanceBy({ minutes: 1 });
    await client.send(
      new PostToConnectionCommand({ ConnectionId: connectionId, Data: "hi" }),
    );
    const received = await client.send(get);

    // Then each message moved the time the connection was last active
    expect(idle).toMatchObject({
      ConnectedAt: connectedAt,
      LastActiveAt: connectedAt,
      Identity: { SourceIp: "127.0.0.1", UserAgent: "chat-client/1.0" },
    });
    expect(sent.LastActiveAt).toStrictEqual(
      new Date("2026-03-01T09:01:00.000Z"),
    );
    expect(received.LastActiveAt).toStrictEqual(
      new Date("2026-03-01T09:02:00.000Z"),
    );
    expect(received.ConnectedAt).toStrictEqual(connectedAt);
  });

  it("closes a deleted connection and runs $disconnect", async () => {
    // Given a connected client
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, events, socket, connectionId } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);

    // When its connection is deleted
    await client.send(
      new DeleteConnectionCommand({ ConnectionId: connectionId }),
    );

    // Then the client learns of it, and the route ran for that connection
    expect(socket.closed).toStrictEqual({
      code: 1000,
      reason: "Connection Closed Normally",
    });
    expect(
      events.map(({ requestContext }) => [
        requestContext.routeKey,
        requestContext.connectionId,
      ]),
    ).toStrictEqual([["$disconnect", connectionId]]);
  });

  it.each([
    [
      "posting",
      (ConnectionId: string): PostToConnectionCommand =>
        new PostToConnectionCommand({ ConnectionId, Data: "hello" }),
    ],
    [
      "reading",
      (ConnectionId: string): GetConnectionCommand =>
        new GetConnectionCommand({ ConnectionId }),
    ],
    [
      "deleting",
      (ConnectionId: string): DeleteConnectionCommand =>
        new DeleteConnectionCommand({ ConnectionId }),
    ],
  ])(
    "answers %s with GoneException once the client has gone",
    async (_name, command) => {
      // Given a client that connected and then closed its connection
      const simAws = new SimAws();
      using simSdk = new SimSdk({ simAws });
      const { api, socket, connectionId } = await chat(simAws);
      const client = clientOf(simSdk, `https://${api.hostname}/dev`);
      await socket.close();

      // When the connection is addressed
      const error = await assertThrowsErrorAsync(async () =>
        client.send(command(connectionId) as GetConnectionCommand),
      );

      // Then it has gone
      assertIdentical(error.name, "GoneException");
      expect(error).toMatchObject({ $metadata: { httpStatusCode: 410 } });
    },
  );

  it("answers with GoneException for a connection of another stage", async () => {
    // Given a client connected to one of an API's two stages
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api, connectionId } = await chat(simAws);
    await simAws.apiGatewayV2().createStage({
      input: { ApiId: api.apiId, StageName: "prod", AutoDeploy: true },
    });
    const client = clientOf(simSdk, `https://${api.hostname}/prod`);

    // When the other stage's endpoint is asked for the connection
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: connectionId })),
    );

    // Then that stage has no such connection
    assertIdentical(error.name, "GoneException");
  });

  it("answers with GoneException while $connect is still running", async () => {
    // Given a $connect handler that posts to the client before accepting it
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const roleArn = await chatRoleArn(simAws);
    const errorNames: string[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        roleArn,
        routeKeys: ["$connect"],
        handler: async ({ requestContext }) => {
          const { domainName, stage, connectionId } = requestContext;
          const client = clientOf(simSdk, `https://${domainName}/${stage}`);
          const error = await assertThrowsErrorAsync(async () =>
            client.send(
              new PostToConnectionCommand({
                ConnectionId: connectionId,
                Data: "welcome",
              }),
            ),
          );
          errorNames.push(error.name);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    // When a client connects
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // Then there was no connection to post to yet
    expect(errorNames).toStrictEqual(["GoneException"]);
    expect(socket.messages).toStrictEqual([]);
  });

  it("refuses a Command with no connection id as the SDK does", async () => {
    // Given a client of an API
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api } = await chat(simAws);
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);

    // When a Command names no connection
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetConnectionCommand({ ConnectionId: undefined })),
    );

    // Then it gets the error the SDK raises before sending
    assertIdentical(
      error.message,
      "No value provided for input HTTP label: ConnectionId.",
    );
  });

  it("reports no user agent for a client that sent none", async () => {
    // Given a client that connected with no User-Agent header
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { api } = await chat(simAws);
    const { connectionId } = await simWebSocketConnectedClientFactory.make(
      {},
      { simAws, api },
    );
    const client = clientOf(simSdk, `https://${api.hostname}/dev`);

    // When its connection is read
    const { Identity } = await client.send(
      new GetConnectionCommand({ ConnectionId: connectionId }),
    );

    // Then there is none to report
    assertUndefined(Identity?.UserAgent);
  });
});
