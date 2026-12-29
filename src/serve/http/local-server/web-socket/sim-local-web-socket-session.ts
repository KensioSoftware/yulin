import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import type { SimWebSocketClose } from "../../../../service/apigatewayv2/websocket/connection/sim-web-socket-client.type.js";
import type { SimWebSocketConnection } from "../../../../service/apigatewayv2/websocket/connection/sim-web-socket-connection.js";
import type { SimWebSocketEndpoint } from "../../../../service/apigatewayv2/websocket/serve/sim-web-socket-endpoint.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import { NodeFetchHttpAdapter } from "../../node-fetch-http-adapter.js";
import type { SimAwsWebSocketRequestRouter } from "../../web-socket/sim-aws-web-socket-request-router.js";
import { SimAwsWebSocketRefused } from "../../web-socket/sim-aws-web-socket.error.js";
import { SimLocalWebSocketClient } from "./sim-local-web-socket-client.js";
import type { SimWsModule, SimWsSocket } from "./sim-ws-module.js";

interface SimLocalWebSocketSessionProperties {
  readonly endpoint: SimWebSocketEndpoint;
  readonly router: SimAwsWebSocketRequestRouter;
  readonly request: IncomingMessage;
  readonly socket: Duplex;
  /** Answer the upgrade request with an HTTP error. */
  readonly refuse: (error: unknown) => void;
  /** Told once an open connection has closed and `$disconnect` has run. */
  readonly finished: () => void;
}

/**
 * One client of the local server, from its upgrade request until its socket
 * closes.
 *
 * It carries the socket's messages and closes to the simulated endpoint, the
 * way `SimAwsWebSocket` carries an in-process client's.
 */
export class SimLocalWebSocketSession {
  readonly #endpoint: SimWebSocketEndpoint;
  readonly #router: SimAwsWebSocketRequestRouter;
  readonly #request: IncomingMessage;
  readonly #socket: Duplex;
  readonly #refuse: (error: unknown) => void;
  readonly #finished: () => void;
  readonly #client = new SimLocalWebSocketClient();
  #connection: SimWebSocketConnection | undefined;
  #closing: Promise<void> | undefined;

  constructor(properties: SimLocalWebSocketSessionProperties) {
    this.#endpoint = properties.endpoint;
    this.#router = properties.router;
    this.#request = properties.request;
    this.#socket = properties.socket;
    this.#refuse = properties.refuse;
    this.#finished = properties.finished;
  }

  /** Whether the client was connected. `finished` is called if it was. */
  get hasOpened(): boolean {
    return this.#client.isAttached;
  }

  /**
   * Answer the upgrade request.
   *
   * `ws` answers a malformed handshake itself. The `$connect` route runs for
   * a valid one, while `ws` holds the upgrade.
   */
  answer({ WebSocketServer }: SimWsModule, head: Buffer): void {
    let subprotocol: string | undefined;

    new WebSocketServer({
      noServer: true,
      clientTracking: false,
      verifyClient: (_info, accept): void => {
        void this.#connect((accepted) => {
          subprotocol = accepted;
          accept(true);
        });
      },
      handleProtocols: (): string | false => subprotocol ?? false,
    }).handleUpgrade(this.#request, this.#socket, head, (socket) => {
      const connection = this.#connection;
      assertDefined(connection, "Simulated WebSocket connection to open");
      this.#open(socket, connection);
    });
  }

  /**
   * Close the connection as the server goes away, and wait for its
   * `$disconnect` route. A client still connecting is dropped.
   */
  async stop(): Promise<void> {
    if (this.#connection === undefined) {
      this.#socket.destroy();

      return;
    }

    await this.#close(this.#connection, {
      code: 1001,
      reason: "Going away",
    });
  }

  async #connect(
    accept: (subprotocol: string | undefined) => void,
  ): Promise<void> {
    try {
      const request = new NodeFetchHttpAdapter().nodeRequestToFetchRequest(
        this.#request,
      );
      const handshake = await this.#endpoint.connect({
        serviceRequest: await this.#router.route(request),
        headerNames: this.#request.rawHeaders.filter(
          (_text, index) => index % 2 === 0,
        ),
        client: this.#client,
      });

      if (handshake.kind === "refused") {
        throw new SimAwsWebSocketRefused(handshake.statusCode, handshake.body);
      }

      this.#connection = handshake.connection;
      accept(handshake.subprotocol);

      if (!this.#client.isAttached) {
        // The client left while its $connect route was running.
        await this.#endpoint.close(handshake.connection, {
          code: 1006,
          reason: "",
        });
      }
    } catch (error) {
      this.#refuse(error);
    }
  }

  /**
   * Take what the client sends from here on.
   *
   * Messages start their routes in the order they arrive. A slow function does
   * not hold up the messages behind it.
   */
  #open(socket: SimWsSocket, connection: SimWebSocketConnection): void {
    socket.on("error", () => {
      // A close always follows, and reports it.
    });
    socket.on("message", (data, isBinary) => {
      void this.#receive(connection, data, isBinary);
    });
    socket.on("close", (code, reason) => {
      void this.#finish(connection, {
        code,
        reason:
          code === 1005
            ? "Client-side close frame status not set"
            : reason.toString(),
      });
    });
    this.#client.attach(socket);
  }

  /**
   * Close the connection, or join the close already under way. It ends when
   * the `$disconnect` route has.
   */
  async #close(
    connection: SimWebSocketConnection,
    close: SimWebSocketClose,
  ): Promise<void> {
    this.#closing ??= this.#endpoint.close(connection, close);
    await this.#closing;
  }

  async #finish(
    connection: SimWebSocketConnection,
    close: SimWebSocketClose,
  ): Promise<void> {
    await this.#close(connection, close);
    this.#finished();
  }

  async #receive(
    connection: SimWebSocketConnection,
    data: Buffer,
    isBinary: boolean,
  ): Promise<void> {
    // A client can go on sending until it has read the close frame.
    if (!connection.isOpen) {
      return;
    }

    if (isBinary) {
      await this.#close(connection, {
        code: 1003,
        reason: "Binary messages are not supported",
      });

      return;
    }

    await this.#endpoint.receive(connection, data.toString());
  }
}
