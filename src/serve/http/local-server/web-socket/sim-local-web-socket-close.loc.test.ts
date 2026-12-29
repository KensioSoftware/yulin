import { once } from "node:events";
import http from "node:http";
import type { Socket } from "node:net";
import {
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  LocalWebSocket,
  refusedUpgrade,
  upgradeHeaders,
} from "../../../../../test/serve/local-web-socket.js";
import {
  listenOnFreePort,
  serverPort,
} from "../../../../../test/serve/held-port.js";
import { ServedProject } from "../../../../../test/serve/served-project.js";
import { servedWebSocketApi } from "../../../../../test/serve/served-web-socket-api.js";
import { SimAws } from "../../../../service/aws/sim-aws.js";
import { repositoryPath } from "../../../../util/filesystem/path.js";
import { simAwsLocalConfig } from "../sim-aws-local.config.js";
import { SimLocalWebSockets } from "./sim-local-web-sockets.js";

describe("Closing a local server with WebSocket clients", () => {
  /** Open a WebSocket on a bare socket that never answers a frame. */
  async function silentClient(url: URL): Promise<Socket> {
    const request = http.get({
      host: simAwsLocalConfig.loopbackAddress,
      port: url.port,
      path: url.pathname,
      headers: { Host: url.host, ...upgradeHeaders },
    });
    const [, socket] = (await once(request, "upgrade")) as [unknown, Socket];

    return socket;
  }

  it("closes every client and waits for $disconnect", async () => {
    // Given two connected clients
    const { srv, url, events } = await servedWebSocketApi({
      routeKeys: ["$disconnect"],
    });
    const clients = [
      await LocalWebSocket.open(url),
      await LocalWebSocket.open(url),
    ];

    // When the server is closed
    await srv.close();

    // Then both were told why, and $disconnect had run for each
    const goingAway = { code: 1001, reason: "Going away" };
    expect(
      await Promise.all(clients.map(async ({ closed }) => closed)),
    ).toStrictEqual([goingAway, goingAway]);
    assertArrayLength(events, 2);
  });

  it("drops a client that never answers the close", async () => {
    // Given a client that has stopped answering
    const { srv, url } = await servedWebSocketApi();
    const socket = await silentClient(url);
    const ended = once(socket, "close");

    // When the server is closed
    await srv.close();

    // Then the client is cut off once the wait is over
    socket.resume();
    await expect(ended).resolves.toBeDefined();
  });

  it("drops a client that is still connecting", async () => {
    // Given a client whose $connect function never finishes
    const { srv, url, events } = await servedWebSocketApi({
      handler: async () =>
        new Promise(() => {
          // Left pending.
        }),
    });
    const client = new LocalWebSocket(url);
    await vi.waitFor(() => {
      assertArrayLength(events, 1);
    });

    // When the server is closed
    await srv.close();

    // Then the client did not connect
    const { code } = await client.closed;
    assertIdentical(code, 1006);
  });

  it("lets the process exit", async () => {
    // Given a script serving a WebSocket API with a client connected
    const project = await ServedProject.of();
    const source = (path: string): string =>
      JSON.stringify(repositoryPath(path));
    await project.writeScript(`
import { SimAws } from ${source("src/index.js")};
import { serveSimAws } from ${source("src/serve/index.js")};
import { simWebSocketApiLambdaProxyFactory } from ${source("src/service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js")};

const simAws = new SimAws();
const srv = await serveSimAws({ simAws });
const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
const socket = new WebSocket(srv.localUrl(api.apiEndpoint + "/dev"));
await new Promise((resolve) => socket.addEventListener("open", resolve));
console.log("connected");
await srv.close();
console.log("closed");
`);

    // When it is run as a process of its own
    const run = await project.run();

    // Then it exited by itself after closing the server
    assertIdentical(run.stdout.trim(), "connected\nclosed");
    assertIdentical(run.code, 0);
  });

  describe("on a server of its own", () => {
    /** Serve upgrade requests alone, and give back the URL to ask at. */
    async function upgradesAt(webSockets: SimLocalWebSockets): Promise<URL> {
      const server = await listenOnFreePort();
      server.on("upgrade", (request, socket, head) => {
        webSockets.handle(request, socket, head);
      });
      onTestFinished(() => {
        server.close();
      });

      return new URL(`ws://localhost:${String(serverPort(server))}/dev`);
    }

    it("names the missing package when ws is not installed", async () => {
      // Given a project without ws
      const warnings: string[] = [];
      const url = await upgradesAt(
        new SimLocalWebSockets({
          simAws: new SimAws(),
          packageName: "ws-absent-from-this-project",
          warn: (line) => {
            warnings.push(line);
          },
        }),
      );

      // When a client asks to connect
      const response = await refusedUpgrade(url);

      // Then the response and the console both say what to install
      assertResponseStatus(response, 501, await describeResponse(response));
      assertStringIncludes(await response.text(), "Add ws to your project");
      assertStringIncludes(warnings.join("\n"), "Add ws to your project");
    });

    it("takes no more clients once it is stopping", async () => {
      // Given a server that is stopping
      const webSockets = new SimLocalWebSockets({ simAws: new SimAws() });
      const url = await upgradesAt(webSockets);
      await webSockets.stopping();

      // When a client asks to connect
      const { closed } = new LocalWebSocket(url);

      // Then its connection is dropped
      const { code } = await closed;
      assertIdentical(code, 1006);
    });
  });
});
