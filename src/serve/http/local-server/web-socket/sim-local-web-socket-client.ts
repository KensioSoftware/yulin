import type {
  SimWebSocketClient,
  SimWebSocketClose,
} from "../../../../service/apigatewayv2/websocket/connection/sim-web-socket-client.type.js";
import type { SimWsSocket } from "./sim-ws-module.js";

/**
 * Sends what API Gateway sends a client over a socket on localhost.
 *
 * The connection opens in the simulation a moment before the client is told
 * so, and a backend can post to it or close it in between. Whatever arrives
 * before the socket waits for it, in order.
 */
export class SimLocalWebSocketClient implements SimWebSocketClient {
  #socket: SimWsSocket | undefined;
  readonly #waiting: ((socket: SimWsSocket) => void)[] = [];

  /** Whether the client has been given its socket. */
  get isAttached(): boolean {
    return this.#socket !== undefined;
  }

  /** Start sending over a socket, beginning with what has waited for it. */
  attach(socket: SimWsSocket): void {
    this.#socket = socket;

    for (const send of this.#waiting) {
      send(socket);
    }
  }

  /** Send a text message. */
  receive(message: string): void {
    this.#send((socket) => {
      socket.send(message);
    });
  }

  /** Close the socket. One the client has already closed is left alone. */
  closed(close: SimWebSocketClose): void {
    this.#send((socket) => {
      socket.close(close.code, close.reason);
    });
  }

  #send(send: (socket: SimWsSocket) => void): void {
    if (this.#socket === undefined) {
      this.#waiting.push(send);

      return;
    }

    send(this.#socket);
  }
}
