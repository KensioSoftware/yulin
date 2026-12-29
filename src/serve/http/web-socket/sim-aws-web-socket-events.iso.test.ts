import {
  assertGreaterThanOrEqual,
  assertSetSize,
  assertStringMatches,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import type { SimWebSocketEvent } from "../../../service/apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import { simWebSocketApiLambdaProxyFactory } from "../../../service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../service/aws/sim-aws.js";
import { SimAwsHttp } from "../sim-aws-http.js";

describe("The events a sim WebSocket API sends to its functions", () => {
  const allRouteKeys = ["$connect", "sendMessage", "$default", "$disconnect"];

  /** The parts of an event that differ on every run, checked by shape. */
  const ids = {
    connectionId: expect.stringMatching(/^[\w-]{15}=$/) as string,
    requestId: expect.stringMatching(/^[\w-]{15}=$/) as string,
    extendedRequestId: expect.stringMatching(/^[\w-]{15}=$/) as string,
  };

  it("sends the documented event to each route", async () => {
    // Given an API routing every kind of event, at a known time
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
    const at = new Date("2026-03-12T19:03:58.000Z");
    simAws.clock().freeze();
    await simAws.clock().setTo(at);
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: allRouteKeys,
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    // When a client connects, sends a message and disconnects
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );
    const message = JSON.stringify({ action: "sendMessage", text: "hello" });
    await socket.send(message);
    await socket.close();

    // Then each route's function received its event
    const context = {
      ...ids,
      requestTime: "12/Mar/2026:19:03:58 +0000",
      messageDirection: "IN",
      stage: "dev",
      connectedAt: at.getTime(),
      requestTimeEpoch: at.getTime(),
      identity: { sourceIp: "127.0.0.1" },
      domainName: api.hostname,
      apiId: api.apiId,
    };
    const headers = {
      Host: api.hostname,
      "Sec-WebSocket-Key": expect.any(String) as string,
      "Sec-WebSocket-Version": "13",
      "X-Amzn-Trace-Id": expect.stringMatching(/^Root=1-/) as string,
      "X-Forwarded-For": "127.0.0.1",
      "X-Forwarded-Port": "443",
      "X-Forwarded-Proto": "https",
    };
    const closedHeaders = {
      Host: api.hostname,
      "x-api-key": "",
      "X-Forwarded-For": "",
      "x-restapi": "",
    };
    const multi = (single: Record<string, string>): Record<string, string[]> =>
      Object.fromEntries(
        Object.entries(single).map(([name, value]) => [name, [value]]),
      );
    expect(events).toStrictEqual([
      {
        headers,
        multiValueHeaders: multi(headers),
        requestContext: {
          ...context,
          routeKey: "$connect",
          eventType: "CONNECT",
        },
        isBase64Encoded: false,
      },
      {
        requestContext: {
          ...context,
          routeKey: "sendMessage",
          eventType: "MESSAGE",
          messageId: expect.stringMatching(/^[\w-]{15}=$/) as string,
        },
        body: message,
        isBase64Encoded: false,
      },
      {
        headers: closedHeaders,
        multiValueHeaders: multi(closedHeaders),
        requestContext: {
          ...context,
          routeKey: "$disconnect",
          eventType: "DISCONNECT",
          disconnectStatusCode: 1005,
          disconnectReason: "Client-side close frame status not set",
        },
        isBase64Encoded: false,
      },
    ]);

    // And all three name the one connection
    assertSetSize(
      new Set(events.map((event) => event.requestContext.connectionId)),
      1,
    );
  });

  it("carries the query string, headers and stage variables", async () => {
    // Given a stage with a variable
    const simAws = new SimAws();
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: allRouteKeys,
        stageVariables: { tableName: "connections" },
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    // When a client connects with a repeated query parameter and headers
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      new URL(`${api.apiEndpoint}/dev/?room=a&room=b`),
      {
        headers: {
          Authorization: "token",
          "User-Agent": "chat-client",
          Upgrade: "websocket",
          "x-sim-aws-source-ip": "203.0.113.9",
        },
      },
    );
    await socket.close(1000, "done");

    // Then the connect event has them, with names spelt as the client did
    expect(events[0]).toMatchObject({
      queryStringParameters: { room: "b" },
      multiValueQueryStringParameters: { room: ["a", "b"] },
      headers: { Authorization: "token", "User-Agent": "chat-client" },
      stageVariables: { tableName: "connections" },
      requestContext: {
        identity: { sourceIp: "203.0.113.9", userAgent: "chat-client" },
      },
    });
    expect(events[0]).not.toHaveProperty("headers.upgrade");

    // And the disconnect event has the client's code and reason
    expect(events[1]).toMatchObject({
      stageVariables: { tableName: "connections" },
      requestContext: {
        disconnectStatusCode: 1000,
        disconnectReason: "done",
      },
    });
  });

  it("stamps each event with simulated time", async () => {
    // Given an open connection
    const simAws = new SimAws();
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        handler: (event) => {
          events.push(event);
        },
      },
      simAws,
    );
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // When a minute passes before a message
    await simAws.clock().advanceBy({ minutes: 1 });
    await socket.send("hello");

    // Then the message is a minute later than the connection
    const context = events[0]?.requestContext;
    assertGreaterThanOrEqual(
      Number(context?.requestTimeEpoch) - Number(context?.connectedAt),
      60_000,
    );
    assertUndefined(context?.disconnectReason);
    assertStringMatches(String(context?.messageId), /=$/);
  });
});
