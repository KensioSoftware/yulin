import {
  assertArrayLength,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  authorizerPolicy,
  connectToStage,
  lambdaGuardedApi,
  tokenHeaders,
} from "../../../../../../test/apigatewayv2/web-socket-authorizer.js";
import { SimAwsHttp } from "../../../../../serve/http/sim-aws-http.js";
import { SimAws } from "../../../../aws/sim-aws.js";
import { simWebSocketApiLambdaProxyFactory } from "../../sim-web-socket-api-lambda-proxy.factory.js";
import type { SimWebSocketEvent } from "../sim-web-socket-event.type.js";

describe("Admitting a WebSocket client by its Lambda authorizer", () => {
  it("invokes the function with the documented event", async () => {
    // Given an API with a Lambda authorizer
    const guarded = await lambdaGuardedApi({
      stageVariables: { room: "lobby" },
    });

    // When a client connects with a header and a query string
    await connectToStage(
      guarded,
      { headers: tokenHeaders },
      "?room=first&room=second",
    );

    // Then the event has the members of AWS's sample event
    const { api, asked, events } = guarded;
    const { accountId, regionName } = api.accountRegionScope;
    const [event] = asked;
    expect(event).toMatchObject({
      type: "REQUEST",
      methodArn: `arn:aws:execute-api:${regionName}:${accountId}:${api.apiId}/dev/$connect`,
      headers: {
        Connection: "upgrade",
        "content-length": "0",
        Upgrade: "websocket",
        Host: api.hostname,
        "X-Chat-Token": "token",
      },
      multiValueHeaders: {
        Upgrade: ["websocket"],
        "X-Chat-Token": ["token"],
      },
      queryStringParameters: { room: "second" },
      multiValueQueryStringParameters: { room: ["first", "second"] },
      stageVariables: { room: "lobby" },
      requestContext: {
        routeKey: "$connect",
        eventType: "CONNECT",
        stage: "dev",
        apiId: api.apiId,
      },
    });
    expect(event).not.toHaveProperty("isBase64Encoded");
    expect(event?.requestContext).not.toHaveProperty("authorizer");

    // And it is about the same request as the $connect event
    const [connect] = events;
    assertIdentical(
      connect?.requestContext.requestId,
      event?.requestContext.requestId,
    );
    assertIdentical(
      connect?.requestContext.connectionId,
      event?.requestContext.connectionId,
    );
  });

  it("sends empty maps for a client with no query string", async () => {
    // Given an API with no stage variables
    const guarded = await lambdaGuardedApi();

    // When a client connects without a query string
    await connectToStage(guarded);

    // Then the maps are there and hold nothing
    expect(guarded.asked).toMatchObject([
      {
        queryStringParameters: {},
        multiValueQueryStringParameters: {},
        stageVariables: {},
      },
    ]);
  });

  it("gives every event of the connection what the function said", async () => {
    // Given a function returning a context, with a member of its own named
    // principalId
    const guarded = await lambdaGuardedApi({
      handler: ({ methodArn }) => ({
        principalId: "user-1",
        policyDocument: authorizerPolicy("Allow", methodArn),
        context: {
          tenant: "acme",
          seats: 3,
          admin: true,
          principalId: "other",
          missing: undefined,
        },
      }),
    });

    // When a client connects, sends two messages and goes
    const socket = await connectToStage(guarded);
    await socket.send("one");
    await socket.send("two");
    await socket.close();

    // Then each event has the context, with its values as strings
    const authorizer = {
      tenant: "acme",
      seats: "3",
      admin: "true",
      principalId: "user-1",
    };
    expect(
      guarded.events.map(({ requestContext }) => [
        requestContext.eventType,
        requestContext.authorizer,
      ]),
    ).toStrictEqual([
      ["CONNECT", authorizer],
      ["MESSAGE", authorizer],
      ["MESSAGE", authorizer],
      ["DISCONNECT", authorizer],
    ]);

    // And the function was asked about the connection alone
    assertArrayLength(guarded.asked, 1);
  });

  it("asks again about a token it has seen", async () => {
    // Given an API with a Lambda authorizer
    const guarded = await lambdaGuardedApi();

    // When two clients connect with the same token
    await connectToStage(guarded);
    await connectToStage(guarded);

    // Then the function decided about both
    assertArrayLength(guarded.asked, 2);
  });

  it("keeps changes the function makes to its event from $connect", async () => {
    // Given a function that rewrites the event it was given
    const guarded = await lambdaGuardedApi({
      handler: (event) => {
        event.requestContext.identity.sourceIp = "192.0.2.1";

        return {
          principalId: "client",
          policyDocument: authorizerPolicy("Allow", event.methodArn),
        };
      },
    });

    // When a client connects
    await connectToStage(guarded);

    // Then the $connect event has the client's own address
    const [connect] = guarded.events;
    assertIdentical(
      connect?.requestContext.identity.sourceIp,
      guarded.asked[0]?.requestContext.identity.sourceIp,
    );
  });

  it("leaves the authorizer out of an open API's events", async () => {
    // Given an API whose $connect route authorizes nobody
    const simAws = new SimAws();
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$connect"],
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    // When a client connects
    await new SimAwsHttp({ simAws }).connectWebSocket(`${api.apiEndpoint}/dev`);

    // Then its event names no authorizer
    assertArrayLength(events, 1);
    assertUndefined(events[0].requestContext.authorizer);
  });
});
