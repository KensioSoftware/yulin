import { PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import { assertIdentical, assertTrue } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { managementClient } from "../../../../test/apigatewayv2/web-socket-management.js";
import { SimSdk } from "../../../sdk/sim-sdk.js";
import { simWebSocketConnectedClientFactory } from "../../../service/apigatewayv2/websocket/connection/sim-web-socket-connected-client.factory.js";
import { simWebSocketRouteResponseFactory } from "../../../service/apigatewayv2/websocket/route/response/sim-web-socket-route-response.factory.js";
import type { SimWebSocketEvent } from "../../../service/apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import {
  simWebSocketApiLambdaProxyFactory,
  type SimWebSocketApiLambdaProxyInput,
} from "../../../service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import type { SimWebSocketApi } from "../../../service/apigatewayv2/websocket/sim-web-socket-api.js";
import { SimAws } from "../../../service/aws/sim-aws.js";
import type { SimAwsWebSocket } from "./sim-aws-web-socket.js";

describe("The limits of a connection to a sim WebSocket API", () => {
  const maximumBytes = 128 * 1024;
  const goingAway = { code: 1001, reason: "Going away" };

  interface Chat {
    readonly simAws: SimAws;
    readonly api: SimWebSocketApi;
    readonly socket: SimAwsWebSocket;
    readonly events: SimWebSocketEvent[];
  }

  /** A client of an API that records its events, on a stopped clock. */
  async function chat(
    input: Partial<SimWebSocketApiLambdaProxyInput> = {},
  ): Promise<Chat> {
    const simAws = new SimAws();
    simAws.clock().freeze();
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$default", "$disconnect"],
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
        ...input,
      },
      simAws,
    );
    const { socket } = await simWebSocketConnectedClientFactory.make(
      {},
      { simAws, api },
    );

    return { simAws, api, socket, events };
  }

  function routeKeys(events: readonly SimWebSocketEvent[]): string[] {
    return events.map(({ requestContext }) => requestContext.routeKey);
  }

  it("closes a connection that has been idle for ten minutes", async () => {
    // Given a client that has sent nothing for almost ten minutes
    const { simAws, socket, events } = await chat();
    const connectedAt = simAws.now().getTime();
    await simAws.clock().advanceBy({ minutes: 9, seconds: 59 });
    assertTrue(socket.isOpen);

    // When the last second passes, and an hour with it
    await simAws.clock().advanceBy({ hours: 1 });

    // Then the client was told the server is going away
    expect(socket.closed).toStrictEqual(goingAway);

    // And $disconnect ran at the limit, with the same code
    expect(events).toMatchObject([
      {
        requestContext: {
          routeKey: "$disconnect",
          disconnectStatusCode: 1001,
          disconnectReason: "Going away",
          requestTimeEpoch: connectedAt + 10 * 60_000,
        },
      },
    ]);
  });

  it.each([
    [
      "the client",
      async ({ socket }: Chat): Promise<void> => {
        await socket.send("hello");
      },
    ],
    [
      "the backend",
      async ({ simAws, api, socket }: Chat): Promise<void> => {
        using simSdk = new SimSdk({ simAws });
        await managementClient(simSdk, `https://${api.hostname}/dev`).send(
          new PostToConnectionCommand({
            ConnectionId: socket.connectionId,
            Data: "hello",
          }),
        );
      },
    ],
  ])("starts the idle limit again for a message from %s", async (_, send) => {
    // Given a connection carrying a message nine minutes in
    const client = await chat();
    const { simAws, socket } = client;
    await simAws.clock().advanceBy({ minutes: 9 });
    await send(client);

    // When nine more minutes pass
    await simAws.clock().advanceBy({ minutes: 9 });

    // Then it is still open, until the tenth
    assertTrue(socket.isOpen);
    await simAws.clock().advanceBy({ minutes: 1 });
    expect(socket.closed).toStrictEqual(goingAway);
  });

  it("closes a busy connection after two hours", async () => {
    // Given a client that sends a message every nine minutes for 117 minutes
    const { simAws, socket, events } = await chat();

    for (let sent = 0; sent < 13; sent += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one message at a time
      await simAws.clock().advanceBy({ minutes: 9 });
      // oxlint-disable-next-line no-await-in-loop -- one message at a time
      await socket.send("hello");
    }

    // When the second hour ends
    assertTrue(socket.isOpen);
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the connection closed, however recent its last message
    expect(socket.closed).toStrictEqual(goingAway);
    assertIdentical(routeKeys(events).at(-1), "$disconnect");
  });

  it("leaves a closed connection alone", async () => {
    // Given a client that left by itself
    const { simAws, socket, events } = await chat();
    await socket.close(1000, "done");

    // When both limits pass
    await simAws.clock().advanceBy({ hours: 3 });

    // Then nothing more happened to it
    expect(socket.closed).toStrictEqual({ code: 1000, reason: "done" });
    expect(routeKeys(events)).toStrictEqual(["$disconnect"]);
  });

  it("carries a message of 128 KB and closes on a larger one", async () => {
    // Given a client that has sent the largest message there is
    const { socket, events } = await chat();
    await socket.send("a".repeat(maximumBytes));
    assertTrue(socket.isOpen);

    // When it sends one more byte than that, in fewer characters
    await socket.send(`${"a".repeat(maximumBytes - 2)}☕`);

    // Then the connection closed, and no route took the message
    expect(socket.closed).toStrictEqual({
      code: 1009,
      reason: "Message too big",
    });
    expect(routeKeys(events)).toStrictEqual(["$default", "$disconnect"]);
  });

  it("refuses to post a message over 128 KB", async () => {
    // Given an SDK client managing an open connection
    const { simAws, api, socket } = await chat();
    using simSdk = new SimSdk({ simAws });
    const client = managementClient(simSdk, `https://${api.hostname}/dev`);
    const post = async (size: number): Promise<unknown> =>
      client.send(
        new PostToConnectionCommand({
          ConnectionId: socket.connectionId,
          Data: "a".repeat(size),
        }),
      );

    // When it posts a message over the limit
    await expect(post(maximumBytes + 1)).rejects.toMatchObject({
      name: "PayloadTooLargeException",
      $metadata: { httpStatusCode: 413 },
    });

    // Then nothing was sent, and the connection carries one at the limit
    expect(socket.messages).toStrictEqual([]);
    await post(maximumBytes);
    assertIdentical(socket.messages[0]?.length, maximumBytes);
  });

  it("measures a posted message as the text the client would get", async () => {
    // Given an SDK client managing an open connection
    const { simAws, api, socket } = await chat();
    using simSdk = new SimSdk({ simAws });
    const client = managementClient(simSdk, `https://${api.hostname}/dev`);

    // When it posts bytes that are under the limit until they are read as text
    const posting = client.send(
      new PostToConnectionCommand({
        ConnectionId: socket.connectionId,
        Data: new Uint8Array(maximumBytes / 2).fill(0xff),
      }),
    );

    // Then the message is refused, and the client gets nothing
    await expect(posting).rejects.toMatchObject({
      name: "PayloadTooLargeException",
    });
    expect(socket.messages).toStrictEqual([]);
  });

  it("sends an error for a reply over 128 KB", async () => {
    // Given a two-way route whose function returns too much
    const { simAws, api, socket } = await chat({
      handler: () => ({ statusCode: 200, body: "a".repeat(maximumBytes + 1) }),
    });
    await simWebSocketRouteResponseFactory.make({}, { simAws, api });

    // When a client sends it a message
    await socket.send("hello");

    // Then the client is told the integration failed
    expect(JSON.parse(socket.messages[0] ?? "")).toMatchObject({
      message: "Internal server error",
    });
  });
});
