import {
  assertArrayEmpty,
  assertArrayLength,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  authorizerPolicy,
  type GuardedWebSocketApi,
  lambdaGuardedApi,
  type LambdaGuardedWebSocketApi,
  iamGuardedApi,
} from "../../../../../test/apigatewayv2/web-socket-authorizer.js";
import {
  LocalWebSocket,
  refusedUpgrade,
} from "../../../../../test/serve/local-web-socket.js";
import { serveSimAws, type SimAwsLocalServer } from "../../../index.js";

describe("Authorizing a WebSocket client of the local server", () => {
  /** An API admitting the clients whose URL has the token `open`. */
  async function tokenGuardedApi(): Promise<LambdaGuardedWebSocketApi> {
    return await lambdaGuardedApi({
      identitySource: "route.request.querystring.token",
      handler: ({ methodArn, queryStringParameters }) => ({
        principalId: "client",
        policyDocument: authorizerPolicy(
          queryStringParameters["token"] === "open" ? "Allow" : "Deny",
          methodArn,
        ),
        context: { room: "lobby" },
      }),
    });
  }

  /** Serve an API on localhost until the test finishes. */
  async function served({
    simAws,
  }: GuardedWebSocketApi): Promise<SimAwsLocalServer> {
    const srv = await serveSimAws({ simAws });
    onTestFinished(async () => {
      await srv.close();
    });

    return srv;
  }

  function stageUrl(
    srv: SimAwsLocalServer,
    { api }: GuardedWebSocketApi,
    query = "",
  ): URL {
    return new URL(`${srv.localUrl(`${api.apiEndpoint}/dev`).href}${query}`);
  }

  it("opens for a client with a good token in its query string", async () => {
    // Given a served API that reads a token from the query string
    const guarded = await tokenGuardedApi();
    const srv = await served(guarded);

    // When a client connects with the token and sends a message
    const client = await LocalWebSocket.open(
      stageUrl(srv, guarded, "?token=open"),
    );
    client.socket.send("hello");
    client.socket.close();
    await client.closed;
    await guarded.simAws.backgroundTasksComplete();

    // Then the message's event has the authorizer's context
    expect(guarded.events[1]?.requestContext).toMatchObject({
      eventType: "MESSAGE",
      authorizer: { principalId: "client", room: "lobby" },
    });
  });

  it("answers 401 and 403 to the clients it refuses", async () => {
    // Given a served API that reads a token from the query string
    const guarded = await tokenGuardedApi();
    const srv = await served(guarded);

    // When clients ask to connect with no token and with a bad one
    const missing = await refusedUpgrade(stageUrl(srv, guarded));
    const denied = await refusedUpgrade(stageUrl(srv, guarded, "?token=other"));

    // Then each has its own status and message
    assertResponseStatus(missing, 401, await describeResponse(missing));
    expect(await missing.json()).toMatchObject({ message: "Unauthorized" });
    assertResponseStatus(denied, 403, await describeResponse(denied));
    expect(await denied.json()).toMatchObject({
      message:
        "User is not authorized to access this resource with an explicit " +
        "deny in an identity-based policy",
    });

    // And the authorizer was asked about the second alone
    assertArrayLength(guarded.asked, 1);
    assertArrayEmpty(guarded.events);
  });

  it("refuses an unsigned client of an IAM route", async () => {
    // Given a served API whose $connect route is behind IAM
    const guarded = await iamGuardedApi();
    const srv = await served(guarded);

    // When a client asks to connect without signing
    const response = await refusedUpgrade(stageUrl(srv, guarded));

    // Then it is refused
    assertResponseStatus(response, 403, await describeResponse(response));
    expect(await response.json()).toMatchObject({
      message: "Missing Authentication Token",
    });
  });
});
