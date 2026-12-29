import { type IncomingMessage, STATUS_CODES } from "node:http";
import type { Duplex } from "node:stream";

import { SimWebSocketEndpoint } from "../../../../service/apigatewayv2/websocket/serve/sim-web-socket-endpoint.js";
import type { SimAws } from "../../../../service/aws/sim-aws.js";
import { SimAwsWebSocketRequestRouter } from "../../web-socket/sim-aws-web-socket-request-router.js";
import { SimAwsWebSocketRefused } from "../../web-socket/sim-aws-web-socket.error.js";
import { simAwsLocalConfig } from "../sim-aws-local.config.js";
import { SimLocalWebSocketSession } from "./sim-local-web-socket-session.js";
import { simWsModule, SimWsPackageMissing } from "./sim-ws-module.js";

/**
 * Whether a request asks to become a WebSocket.
 *
 * Any other upgrade is one a server may ignore, such as the `h2c` some HTTP
 * clients offer with every request. Those stay ordinary requests. Node before
 * 24.9 has no such choice, and they are answered with a 400 there.
 */
export function isWebSocketUpgrade(request: IncomingMessage): boolean {
  return request.headers.upgrade?.toLowerCase() === "websocket";
}

interface SimLocalWebSocketsProperties {
  readonly simAws: SimAws;

  /** The package to load the protocol from, when it is not `ws`. */
  readonly packageName?: string;

  /** Where the warning about a missing package goes. */
  readonly warn?: (line: string) => void;
}

/**
 * The WebSocket side of the local server.
 *
 * It answers upgrade requests, and holds each client until its socket has
 * closed and its `$disconnect` route has finished. Node stops tracking a socket
 * that has been upgraded.
 */
export class SimLocalWebSockets {
  readonly #simAws: SimAws;
  readonly #packageName: string | undefined;
  readonly #warn: (line: string) => void;
  readonly #endpoint: SimWebSocketEndpoint;
  readonly #router: SimAwsWebSocketRequestRouter;
  readonly #sessions = new Map<Duplex, SimLocalWebSocketSession>();
  #isStopping = false;

  constructor(properties: SimLocalWebSocketsProperties) {
    this.#simAws = properties.simAws;
    this.#packageName = properties.packageName;
    // oxlint-disable-next-line no-console -- the simulator has no logger
    this.#warn = properties.warn ?? console.warn;
    this.#endpoint = new SimWebSocketEndpoint(properties);
    this.#router = new SimAwsWebSocketRequestRouter(properties);
  }

  /**
   * Answer one upgrade request, on a socket Node has let go of.
   */
  handle(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (this.#isStopping) {
      socket.destroy();

      return;
    }

    // With no listener, a client resetting its connection would throw.
    socket.on("error", () => {
      socket.destroy();
    });

    const finished = (): void => {
      this.#sessions.delete(socket);
    };
    const refuse = (error: unknown): void => {
      this.#refuse(socket, error);
    };
    const session = new SimLocalWebSocketSession({
      endpoint: this.#endpoint,
      router: this.#router,
      request,
      socket,
      refuse,
      finished,
    });

    this.#sessions.set(socket, session);
    socket.once("close", () => {
      if (!session.hasOpened) {
        finished();
      }
    });

    void this.#answer(session, head, refuse);
  }

  /**
   * Close every client, and wait a limited time for the closes to finish.
   */
  async stopping(): Promise<void> {
    this.#isStopping = true;

    const sockets = this.#sessions.keys().toArray();

    if (sockets.length === 0) {
      return;
    }

    const timeout = Promise.withResolvers<undefined>();
    const timer = setTimeout(() => {
      timeout.resolve(undefined);
    }, simAwsLocalConfig.webSocketCloseWaitMs);

    await Promise.race([
      timeout.promise,
      Promise.all([
        ...sockets.map(
          async (socket) =>
            new Promise((resolve) => {
              if (socket.closed) {
                resolve(undefined);
              }

              socket.once("close", resolve);
            }),
        ),
        ...this.#sessions.values().map(async (session) => session.stop()),
      ]),
    ]);
    clearTimeout(timer);

    for (const socket of sockets) {
      socket.destroy();
    }
  }

  async #answer(
    session: SimLocalWebSocketSession,
    head: Buffer,
    refuse: (error: unknown) => void,
  ): Promise<void> {
    try {
      const wsModule = await simWsModule(this.#packageName);

      // Stopping while the package loaded has dropped the client.
      if (!this.#isStopping) {
        session.answer(wsModule, head);
      }
    } catch (error) {
      refuse(error);
    }
  }

  /**
   * Answer an upgrade request with an HTTP error, and end the connection.
   *
   * A browser shows a page neither the status nor the body, and a developer
   * has only the console to learn of a missing package from.
   */
  #refuse(socket: Duplex, error: unknown): void {
    if (error instanceof SimWsPackageMissing) {
      this.#warn(error.message);
    }

    const { statusCode, body } = refusal(error);
    // oxlint-disable-next-line security/detect-object-injection -- a number
    const statusText = STATUS_CODES[statusCode] ?? "";

    socket.once("finish", () => {
      socket.destroy();
    });
    socket.end(
      [
        `HTTP/1.1 ${String(statusCode)} ${statusText}`,
        "Connection: close",
        "Content-Type: application/json",
        `Content-Length: ${String(Buffer.byteLength(body))}`,
        `Date: ${this.#simAws.now().toUTCString()}`,
        "",
        body,
      ].join("\r\n"),
    );
  }
}

/**
 * The status and body to refuse an upgrade request with.
 *
 * A `$connect` function can answer with any number for a status. One that is
 * no HTTP error or redirect would leave the client waiting, and is a 502.
 */
function refusal(error: unknown): {
  readonly statusCode: number;
  readonly body: string;
} {
  if (error instanceof SimAwsWebSocketRefused) {
    const { statusCode, body } = error;

    return {
      statusCode: statusCode >= 300 && statusCode <= 599 ? statusCode : 502,
      body,
    };
  }

  // What is left is a request that cannot be read.
  return {
    statusCode: error instanceof SimWsPackageMissing ? 501 : 400,
    body: JSON.stringify({
      message: error instanceof Error ? error.message : "Bad Request",
    }),
  };
}
