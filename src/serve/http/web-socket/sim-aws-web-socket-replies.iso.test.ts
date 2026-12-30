import { assertTrue } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { simWebSocketConnectedClientFactory } from "../../../service/apigatewayv2/websocket/connection/sim-web-socket-connected-client.factory.js";
import { simWebSocketRouteResponseFactory } from "../../../service/apigatewayv2/websocket/route/response/sim-web-socket-route-response.factory.js";
import { simWebSocketMockRouteFactory } from "../../../service/apigatewayv2/websocket/route/sim-web-socket-mock-route.factory.js";
import { simWebSocketApiLambdaProxyFactory } from "../../../service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../service/aws/sim-aws.js";

describe("What a route of a sim WebSocket API replies with", () => {
  /** What a client receives after one message to a two-way route. */
  async function reply(result: unknown): Promise<readonly string[]> {
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      { handler: () => result },
      simAws,
    );
    await simWebSocketRouteResponseFactory.make({}, { simAws, api });
    const { socket } = await simWebSocketConnectedClientFactory.make(
      {},
      { simAws, api },
    );
    await socket.send("hello");
    assertTrue(socket.isOpen);

    return socket.messages;
  }

  it.each([200, 500])(
    "sends the body a function returned with status %d",
    async (statusCode) => {
      // Given a function returning a body behind a two-way route
      // When a client sends the route a message
      const messages = await reply({ statusCode, body: "received" });

      // Then the body is the whole of what it receives
      expect(messages).toStrictEqual(["received"]);
    },
  );

  it.each([{ statusCode: 200 }, { statusCode: 200, body: "" }])(
    "sends nothing for %j",
    async (result) => {
      // Given a function with nothing to say behind a two-way route
      // When a client sends the route a message
      // Then it receives nothing
      expect(await reply(result)).toStrictEqual([]);
    },
  );

  it.each([
    ["no result", undefined],
    ["a body and no status", { body: "received" }],
    ["a body that is not text", { statusCode: 200, body: { ok: true } }],
  ])("sends an error for %s", async (_name, result) => {
    // Given a function returning what a proxy integration cannot read
    // When a client sends its two-way route a message
    const [message = "", ...rest] = await reply(result);

    // Then the client is told the integration failed
    expect(JSON.parse(message)).toMatchObject({
      message: "Internal server error",
    });
    expect(rest).toStrictEqual([]);
  });

  it("goes back to sending nothing without its route response", async () => {
    // Given a two-way route that has its route response deleted
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      { handler: () => ({ statusCode: 200, body: "received" }) },
      simAws,
    );
    const { RouteResponseId } = await simWebSocketRouteResponseFactory.make(
      {},
      { simAws, api },
    );
    await simAws.apiGatewayV2().deleteRouteResponse({
      input: {
        ApiId: api.apiId,
        RouteId: api.routes.findByKey("$default")?.routeId,
        RouteResponseId,
      },
    });

    // When a client sends the route a message
    const { socket } = await simWebSocketConnectedClientFactory.make(
      {},
      { simAws, api },
    );
    await socket.send("hello");

    // Then what the function returned stays with the API
    expect(socket.messages).toStrictEqual([]);
  });

  it("runs routes that have a mock integration", async () => {
    // Given an API whose connection routes, and one two-way route, are mocks
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      { permittedSource: undefined },
      simAws,
    );
    await Promise.all(
      ["$connect", "$disconnect", "ping"].map(async (routeKey) =>
        simWebSocketMockRouteFactory.make({ routeKey }, { simAws, api }),
      ),
    );
    await simWebSocketRouteResponseFactory.make(
      { routeKey: "ping" },
      { simAws, api },
    );

    // When a client connects, pings and leaves
    const { socket } = await simWebSocketConnectedClientFactory.make(
      {},
      { simAws, api },
    );
    await socket.send('{"action":"ping"}');
    await socket.close();

    // Then each route succeeded, and the mock had no message to reply with
    expect(socket.messages).toStrictEqual([]);
    expect(socket.closed).toMatchObject({ code: 1005 });
  });
});
