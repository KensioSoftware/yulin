import { once } from "node:events";
import http from "node:http";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it, vi } from "vitest";

import {
  LocalWebSocket,
  refusedUpgrade,
  upgradeHeaders,
} from "../../../../../test/serve/local-web-socket.js";
import { servedWebSocketApi } from "../../../../../test/serve/served-web-socket-api.js";
import { simAwsLocalConfig } from "../sim-aws-local.config.js";

describe("Connecting a WebSocket client to the local server", () => {
  it("negotiates the subprotocol the $connect function returns", async () => {
    // Given a $connect function that picks one of the subprotocols offered
    const { url } = await servedWebSocketApi({
      handler: () => ({
        statusCode: 200,
        headers: { "Sec-WebSocket-Protocol": "chat.v2" },
      }),
    });

    // When a client offers two
    const client = await LocalWebSocket.open(url, ["chat.v1", "chat.v2"]);

    // Then it has the one the function picked
    assertIdentical(client.socket.protocol, "chat.v2");
  });

  it("does not open for a client whose subprotocols are ignored", async () => {
    // Given a $connect function that names no subprotocol
    const { url } = await servedWebSocketApi();

    // When a client offers one
    const connecting = LocalWebSocket.open(url, ["chat.v1"]);

    // Then the client drops the connection
    await expect(connecting).rejects.toThrow(/did not open/);
  });

  it("passes on the client's headers and query string", async () => {
    // Given a $connect function that refuses everyone
    const { url, events } = await servedWebSocketApi({
      handler: () => ({ statusCode: 401 }),
    });

    // When a client asks to connect with a token and a room
    await refusedUpgrade(new URL(`${url.href}?room=a&room=b`), {
      ...upgradeHeaders,
      "X-Chat-Token": "token",
    });

    // Then the event has them, spelt as the client spelt them
    expect(events).toMatchObject([
      {
        headers: { "X-Chat-Token": "token" },
        multiValueQueryStringParameters: { room: ["a", "b"] },
      },
    ]);
  });

  it.each([
    [401, 401],
    [302, 302],
    // A client would take 101 for an accepted upgrade.
    [101, 502],
  ])(
    "answers the upgrade for a $connect status of %i with %i",
    async (statusCode, status) => {
      // Given a $connect function that refuses the client
      const { url, api } = await servedWebSocketApi({
        handler: () => ({ statusCode }),
      });

      // When a client asks to connect
      const response = await refusedUpgrade(url);

      // Then that is the status of the HTTP response
      assertResponseStatus(response, status, await describeResponse(response));
      assertIdentical(await response.text(), "");
      assertArrayEmpty(api.connections.list());
    },
  );

  it("passes on the reason an API refuses every client for", async () => {
    // Given an API whose $connect route could not be deployed
    const { url, api } = await servedWebSocketApi({ routeKeys: ["$default"] });
    api.refuseClients("The $connect route was skipped");

    // When a client asks to connect
    const response = await refusedUpgrade(url);

    // Then the reason is in the body of a 501
    assertResponseStatus(response, 501, await describeResponse(response));
    assertStringIncludes(
      await response.text(),
      "The $connect route was skipped",
    );
  });

  it("refuses an unknown host or stage, and goes on serving", async () => {
    // Given a served API
    const { srv, url } = await servedWebSocketApi();

    // When clients ask for a host and a stage that are not there
    const host = await refusedUpgrade(
      srv.localUrl("wss://chat.example.com/dev"),
    );
    const stage = await refusedUpgrade(new URL("/prod", url));

    // Then each is refused, and a client of the API still connects
    assertResponseStatus(host, 501, await describeResponse(host));
    assertStringIncludes(await host.text(), "No simulated WebSocket API");
    assertResponseStatus(stage, 403, await describeResponse(stage));
    await LocalWebSocket.open(url);
  });

  it.each([
    ["no key", { ...upgradeHeaders, "Sec-WebSocket-Key": "" }],
    ["a Host that is no hostname", { ...upgradeHeaders, Host: "not a host" }],
    [
      "a caller nobody can be",
      { ...upgradeHeaders, "x-sim-aws-source-ip": "?" },
    ],
  ])("answers a request with %s with a 400", async (_name, headers) => {
    // Given a served API
    const { url, events } = await servedWebSocketApi();

    // When a client sends a request that cannot be an upgrade
    const response = await refusedUpgrade(url, headers);

    // Then it is refused with no function run, and the server goes on serving
    assertResponseStatus(response, 400, await describeResponse(response));
    expect(events).toStrictEqual([]);
    await LocalWebSocket.open(url);
  });

  it("disconnects a client that left while $connect was running", async () => {
    // Given a $connect function still deciding
    const deciding = Promise.withResolvers<undefined>();
    const { url, api, events } = await servedWebSocketApi({
      handler: async () => {
        await deciding.promise;

        return { statusCode: 200 };
      },
    });
    const request = http.get({
      host: simAwsLocalConfig.loopbackAddress,
      port: url.port,
      path: url.pathname,
      headers: { Host: url.host, ...upgradeHeaders },
    });
    request.on("error", () => undefined);
    await vi.waitFor(() => {
      assertArrayLength(events, 1);
    });

    // When the client resets its connection and is then accepted
    request.socket?.resetAndDestroy();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    deciding.resolve(undefined);

    // Then the API learns that it has gone
    await vi.waitFor(() => {
      expect(events[1]).toMatchObject({
        requestContext: { eventType: "DISCONNECT", disconnectStatusCode: 1006 },
      });
    });
    assertArrayEmpty(api.connections.list());
  });

  it("answers a request offering another upgrade as HTTP", async () => {
    // Given a client that offers HTTP/2 with an ordinary request
    const { srv } = await servedWebSocketApi();
    const request = http.get({
      host: simAwsLocalConfig.loopbackAddress,
      port: srv.port,
      headers: {
        Host: `nowhere.sim-aws.localhost:${srv.port}`,
        Connection: "Upgrade, HTTP2-Settings",
        Upgrade: "h2c",
        "HTTP2-Settings": "",
      },
    });

    // When it is served
    const [response] = (await once(request, "response")) as [
      http.IncomingMessage,
    ];
    response.resume();

    // Then the answer is the one an HTTP request gets
    assertIdentical(response.statusCode, 501);
    assertIdentical(
      response.headers["content-type"],
      "text/plain; charset=utf-8",
    );
  });
});
