import type {
  SimWebSocketClient,
  SimWebSocketClose,
} from "../../../service/apigatewayv2/websocket/connection/sim-web-socket-client.type.js";
import type { SimWebSocketConnection } from "../../../service/apigatewayv2/websocket/connection/sim-web-socket-connection.js";
import type { SimWebSocketEndpoint } from "../../../service/apigatewayv2/websocket/serve/sim-web-socket-endpoint.js";

/**
 * Collects what API Gateway sends to an in-process client.
 */
export class SimAwsWebSocketInbox implements SimWebSocketClient {
  public readonly messages: string[] = [];
  public close: SimWebSocketClose | undefined;

  /** Keep a message in the order it arrived. */
  receive(message: string): void {
    this.messages.push(message);
  }

  /** Record how the connection closed. */
  closed(close: SimWebSocketClose): void {
    this.close = close;
  }
}

interface SimAwsWebSocketProperties {
  readonly endpoint: SimWebSocketEndpoint;
  readonly connection: SimWebSocketConnection;
  readonly inbox: SimAwsWebSocketInbox;
  readonly protocol: string;
}

/**
 * An open connection from a test to a simulated WebSocket API.
 *
 * `SimAwsHttp.connectWebSocket` opens one in process, with no server
 * listening.
 */
export class SimAwsWebSocket {
  /**
   * The subprotocol the `$connect` handler picked, or the empty string for a
   * client that offered none.
   */
  public readonly protocol: string;

  readonly #endpoint: SimWebSocketEndpoint;
  readonly #connection: SimWebSocketConnection;
  readonly #inbox: SimAwsWebSocketInbox;

  constructor(properties: SimAwsWebSocketProperties) {
    this.#endpoint = properties.endpoint;
    this.#connection = properties.connection;
    this.#inbox = properties.inbox;
    this.protocol = properties.protocol;
  }

  /**
   * The id API Gateway gave the connection, as the handler's events carry it.
   * A client on AWS is not told it. A test reads it here to address the
   * connection through the management API.
   */
  get connectionId(): string {
    return this.#connection.connectionId;
  }

  /**
   * Whether the connection is still open.
   */
  get isOpen(): boolean {
    return this.#connection.isOpen;
  }

  /**
   * Every message this client has been sent, oldest first.
   */
  get messages(): readonly string[] {
    return this.#inbox.messages;
  }

  /**
   * The code and reason the connection closed with, or undefined while it is
   * open.
   */
  get closed(): SimWebSocketClose | undefined {
    return this.#inbox.close;
  }

  /**
   * Send a text message, and wait for the route it matched to finish.
   *
   * A handler that throws leaves this resolved. The client is sent an error
   * message, as it is on AWS.
   */
  async send(message: string): Promise<void> {
    if (!this.isOpen) {
      throw new Error("The simulated WebSocket connection is closed");
    }

    await this.#endpoint.receive(this.#connection, message);
  }

  /**
   * Close the connection, and wait for the `$disconnect` route to finish.
   *
   * Closing with no code reports 1005 to the handler. That is the code
   * reserved for a close frame that carried none.
   */
  async close(code?: number, reason = ""): Promise<void> {
    await this.#endpoint.close(
      this.#connection,
      code === undefined
        ? { code: 1005, reason: "Client-side close frame status not set" }
        : { code, reason },
    );
  }
}
