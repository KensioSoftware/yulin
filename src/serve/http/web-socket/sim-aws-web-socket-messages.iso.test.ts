import {
  assertFalse,
  assertIdentical,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { simWebSocketApiLambdaProxyFactory } from "../../../service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../service/aws/sim-aws.js";
import { SimAwsHttp } from "../sim-aws-http.js";
import type { SimAwsWebSocket } from "./sim-aws-web-socket.js";

describe("Sending messages to a sim WebSocket API", () => {
  /** Connect to an API with these routes, noting the route keys invoked. */
  async function connected(
    routeKeys: readonly string[],
    permittedSource = "*",
  ): Promise<{ socket: SimAwsWebSocket; invoked: string[] }> {
    const simAws = new SimAws();
    const invoked: string[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys,
        permittedSource,
        handler: (event) => {
          invoked.push(event.requestContext.routeKey);

          return { statusCode: 200, body: "reply" };
        },
      },
      simAws,
    );
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    return { socket, invoked };
  }

  function errorMessage(message: string): object {
    return {
      message,
      connectionId: expect.any(String) as string,
      requestId: expect.any(String) as string,
    };
  }

  function received(socket: SimAwsWebSocket): unknown[] {
    return socket.messages.map((text) => JSON.parse(text) as unknown);
  }

  it.each([
    ["the route it names", '{"action":"join"}', "join"],
    ["$default when nothing matches", '{"action":"leave"}', "$default"],
    ["$default when it is not JSON", "hello", "$default"],
    ["$default when it names $connect", '{"action":"$connect"}', "$default"],
  ])("sends a message to %s", async (_name, message, routeKey) => {
    // Given an API with a custom route beside the predefined ones
    const { socket, invoked } = await connected([
      "$connect",
      "join",
      "$default",
    ]);

    // When a client sends the message
    await socket.send(message);

    // Then one route's function ran for it, and its result stayed there
    expect(invoked).toStrictEqual(["$connect", routeKey]);
    expect(socket.messages).toStrictEqual([]);
  });

  it("tells the client when no route takes its message", async () => {
    // Given an API with no $default route
    const { socket, invoked } = await connected(["join"]);

    // When a client sends a message matching nothing
    await socket.send('{"action":"leave"}');

    // Then it is sent an error, and the connection stays open
    expect(received(socket)).toStrictEqual([errorMessage("Forbidden")]);
    expect(invoked).toStrictEqual([]);
    assertTrue(socket.isOpen);
  });

  it("tells the client when a handler throws", async () => {
    // Given an API whose handler is broken
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        handler: () => {
          throw new Error("The table is missing");
        },
      },
      simAws,
    );
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // When a client sends a message
    await socket.send("hello");

    // Then it is sent an error, and the connection stays open
    expect(received(socket)).toStrictEqual([
      errorMessage("Internal server error"),
    ]);
    assertTrue(socket.isOpen);
  });

  it("invokes only the route its permission names", async () => {
    // Given the source ARN CDK writes for a $connect route
    const { socket, invoked } = await connected(
      ["$connect", "$default", "$disconnect"],
      "*$connect",
    );

    // When the client sends a message and closes
    await socket.send("hello");
    await socket.close();

    // Then $connect was invoked, and nothing else could be
    expect(invoked).toStrictEqual(["$connect"]);
    expect(received(socket)).toStrictEqual([
      errorMessage("Internal server error"),
    ]);
  });

  it("does not open without a permission for $connect", async () => {
    // Given a permission for another route
    // When a client connects
    const connecting = connected(["$connect", "$default"], "*$default");

    // Then the integration could not be invoked
    await expect(connecting).rejects.toMatchObject({ statusCode: 500 });
  });

  it("runs $disconnect once, and then sends nothing", async () => {
    // Given an open connection
    const { socket, invoked } = await connected(["$disconnect"]);
    assertUndefined(socket.closed);

    // When the client closes it twice
    await socket.close(1000, "done");
    await socket.close();

    // Then the route ran once, with the first close
    expect(invoked).toStrictEqual(["$disconnect"]);
    expect(socket.closed).toStrictEqual({ code: 1000, reason: "done" });
    assertFalse(socket.isOpen);
    await expect(socket.send("hello")).rejects.toThrow(/is closed/);
  });

  it("sends nothing to a client that left before its handler failed", async () => {
    // Given a handler that fails once the client has gone
    const simAws = new SimAws();
    const gone = Promise.withResolvers<undefined>();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        handler: async () => {
          await gone.promise;
          throw new Error("The table is missing");
        },
      },
      simAws,
    );
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // When the client sends a message and closes before it is handled
    const sending = socket.send("hello");
    await socket.close();
    gone.resolve(undefined);
    await sending;

    // Then the error is not delivered
    expect(socket.messages).toStrictEqual([]);
  });

  it("closes on an API with no $disconnect route", async () => {
    // Given an API that hears nothing about a client leaving
    const { socket, invoked } = await connected(["$default"]);

    // When the client closes
    await socket.close(3001);

    // Then it is closed, and no function ran
    assertIdentical(socket.closed?.code, 3001);
    expect(invoked).toStrictEqual([]);
  });
});
