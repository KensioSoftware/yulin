import {
  ApiGatewayManagementApiClient,
  DeleteConnectionCommand,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
} from "@kensio/smartass";
import { describe, expect, it, vi } from "vitest";

import { LocalWebSocket } from "../../../../../test/serve/local-web-socket.js";
import { servedWebSocketApi } from "../../../../../test/serve/served-web-socket-api.js";
import { SimSdk } from "../../../../sdk/sim-sdk.js";
import { SimWebSocketEndpoint } from "../../../../service/apigatewayv2/websocket/serve/sim-web-socket-endpoint.js";
import type { SimWebSocketApi } from "../../../../service/apigatewayv2/websocket/sim-web-socket-api.js";
import { SimAws } from "../../../../service/aws/sim-aws.js";

describe("WebSocket clients of the local server", () => {
  function managementClient(
    simSdk: SimSdk,
    api: SimWebSocketApi,
  ): ApiGatewayManagementApiClient {
    const client = new ApiGatewayManagementApiClient({
      region: "us-east-1",
      endpoint: `https://${api.hostname}/dev`,
    });
    simSdk.intercept(client);

    return client;
  }

  it("runs each route for a client that connects, sends and closes", async () => {
    // Given a served API
    const { url, api, events } = await servedWebSocketApi();

    // When a client connects, sends a message and closes
    const client = await LocalWebSocket.open(url);
    client.socket.send("hello");
    client.socket.close(3001, "done");
    const closed = await client.closed;

    // Then each route's function had its event, in turn
    await vi.waitFor(() => {
      assertArrayLength(events, 3);
    });
    expect(events).toMatchObject([
      {
        headers: {
          Host: api.hostname,
          "Sec-WebSocket-Version": "13",
        },
        requestContext: { eventType: "CONNECT", stage: "dev" },
      },
      { body: "hello", requestContext: { eventType: "MESSAGE" } },
      {
        requestContext: {
          eventType: "DISCONNECT",
          disconnectStatusCode: 3001,
          disconnectReason: "done",
        },
      },
    ]);
    expect(closed).toStrictEqual({ code: 3001, reason: "done" });
    assertArrayEmpty(api.connections.list());
  });

  it("reports a close with no status the way AWS does", async () => {
    // Given a connected client
    const { url, events } = await servedWebSocketApi({
      routeKeys: ["$disconnect"],
    });
    const client = await LocalWebSocket.open(url);

    // When it closes without giving a code
    client.socket.close();

    // Then the $disconnect event has the code reserved for that
    await vi.waitFor(() => {
      expect(events).toMatchObject([
        {
          requestContext: {
            disconnectStatusCode: 1005,
            disconnectReason: "Client-side close frame status not set",
          },
        },
      ]);
    });
  });

  it("routes messages sent straight after opening, in order", async () => {
    // Given a client that sends as soon as it is open
    const { url, events } = await servedWebSocketApi({
      routeKeys: ["$default"],
    });
    const messages = Array.from({ length: 50 }, (_, index) => String(index));
    const client = new LocalWebSocket(url);

    // When it sends a burst of messages
    client.socket.addEventListener("open", () => {
      for (const message of messages) {
        client.socket.send(message);
      }
    });

    // Then the route's function had every one, in the order they were sent
    await vi.waitFor(() => {
      assertArrayLength(events, messages.length);
    });
    expect(
      events.map((event) => ("body" in event ? event.body : undefined)),
    ).toStrictEqual(messages);
  });

  it("delivers what a backend posts through @connections, in order", async () => {
    // Given a client connected over a socket
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const { url, api } = await servedWebSocketApi({}, simAws);
    const client = await LocalWebSocket.open(url);
    const management = managementClient(simSdk, api);
    const ConnectionId = api.connections.list()[0]?.connectionId;

    // When a backend posts to it, then deletes the connection
    await management.send(
      new PostToConnectionCommand({ ConnectionId, Data: "one" }),
    );
    await management.send(
      new PostToConnectionCommand({ ConnectionId, Data: "two" }),
    );
    await management.send(new DeleteConnectionCommand({ ConnectionId }));

    // Then the client had both messages before the close
    expect(await client.closed).toStrictEqual({
      code: 1000,
      reason: "Connection Closed Normally",
    });
    expect(client.messages).toStrictEqual(["one", "two"]);
  });

  it("keeps what is posted before the client is told it is connected", async () => {
    // Given a backend that posts to a connection the moment it is open
    const simAws = new SimAws();
    const { url, api } = await servedWebSocketApi(
      { routeKeys: ["$default"] },
      simAws,
    );
    const add = api.connections.add.bind(api.connections);
    vi.spyOn(api.connections, "add").mockImplementation((connection) => {
      add(connection);
      connection.post("welcome");
      connection.post("to the room");
    });

    // When a client connects
    const client = await LocalWebSocket.open(url);

    // Then it is sent both messages, in order
    expect(await client.received(2)).toStrictEqual(["welcome", "to the room"]);
  });

  it("closes a connection that sends a binary message with 1003", async () => {
    // Given a connected client
    const { url, events } = await servedWebSocketApi({
      routeKeys: ["$default", "$disconnect"],
    });
    const client = await LocalWebSocket.open(url);

    // When it sends a binary message, with a text message behind it
    client.socket.send(new Uint8Array([1, 2, 3]));
    client.socket.send("hello");

    // Then it is disconnected, and neither message reached a function
    const closed = await client.closed;
    assertIdentical(closed.code, 1003);
    await vi.waitFor(() => {
      expect(events).toMatchObject([
        {
          requestContext: {
            eventType: "DISCONNECT",
            disconnectStatusCode: 1003,
          },
        },
      ]);
    });
  });

  it("shares its connections with an in-process endpoint", async () => {
    // Given a client connected over a socket
    const { simAws, url, api } = await servedWebSocketApi();
    const client = await LocalWebSocket.open(url);
    const [connection] = api.connections.list();
    assertNonNullable(connection);

    // When another endpoint of the same simulation closes the connection
    await new SimWebSocketEndpoint({ simAws }).close(connection, {
      code: 4000,
      reason: "moved",
    });

    // Then the client is told
    expect(await client.closed).toStrictEqual({ code: 4000, reason: "moved" });
  });
});
