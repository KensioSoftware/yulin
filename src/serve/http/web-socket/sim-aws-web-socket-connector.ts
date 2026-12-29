import { randomBytes } from "node:crypto";

import { SimWebSocketEndpoint } from "../../../service/apigatewayv2/websocket/serve/sim-web-socket-endpoint.js";
import type { SimAws } from "../../../service/aws/sim-aws.js";
import type { SimAwsRequestAuthenticator } from "../request/sim-aws-request-authenticator.js";
import { SimAwsWebSocketRequestRouter } from "./sim-aws-web-socket-request-router.js";
import { SimAwsWebSocketRefused } from "./sim-aws-web-socket.error.js";
import { SimAwsWebSocket, SimAwsWebSocketInbox } from "./sim-aws-web-socket.js";

/**
 * What a client can say when it opens a WebSocket.
 */
export interface SimAwsWebSocketOptions {
  /** Headers of the upgrade request, spelt as the handler should see them. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
  /** The subprotocols to offer, in order of preference. */
  readonly protocols?: readonly string[] | undefined;
}

interface SimAwsWebSocketConnectorProperties {
  readonly simAws: SimAws;
  readonly authenticator: SimAwsRequestAuthenticator;
}

/**
 * Opens in-process WebSocket connections into a simulated AWS environment.
 */
export class SimAwsWebSocketConnector {
  readonly #router: SimAwsWebSocketRequestRouter;
  readonly #endpoint: SimWebSocketEndpoint;

  constructor(properties: SimAwsWebSocketConnectorProperties) {
    this.#router = new SimAwsWebSocketRequestRouter(properties);
    this.#endpoint = new SimWebSocketEndpoint(properties);
  }

  /**
   * Open a connection, or throw a `SimAwsWebSocketRefused`.
   */
  async connect(
    input: string | URL,
    options: SimAwsWebSocketOptions = {},
  ): Promise<SimAwsWebSocket> {
    const protocols = [...(options.protocols ?? [])];
    const headers = {
      ...options.headers,
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      "Sec-WebSocket-Version": "13",
      ...(protocols.length > 0 && {
        "Sec-WebSocket-Protocol": protocols.join(", "),
      }),
    };
    // The Fetch API takes HTTP URLs. The two ports are the same ones.
    const url = new URL(input).href.replace(/^ws/u, "http");
    const inbox = new SimAwsWebSocketInbox();
    const handshake = await this.#endpoint.connect({
      serviceRequest: await this.#router.route(new Request(url, { headers })),
      headerNames: Object.keys(headers),
      client: inbox,
    });

    if (handshake.kind === "refused") {
      throw new SimAwsWebSocketRefused(handshake.statusCode, handshake.body);
    }

    const { connection, subprotocol } = handshake;

    if (!this.#acceptable(protocols, subprotocol)) {
      await this.#endpoint.close(connection, { code: 1006, reason: "" });

      throw new Error(
        `The simulated WebSocket client offered the subprotocols ` +
          `[${protocols.join(", ")}] and the $connect handler answered with ` +
          `${subprotocol ?? "none"}. A handler accepts one by returning it ` +
          `in a Sec-WebSocket-Protocol header.`,
      );
    }

    return new SimAwsWebSocket({
      endpoint: this.#endpoint,
      connection,
      inbox,
      protocol: subprotocol ?? "",
    });
  }

  /**
   * Whether a client keeps a connection given this subprotocol. Browsers and
   * the `ws` package drop one that names a subprotocol they did not offer, or
   * names none after they offered some.
   */
  #acceptable(
    protocols: readonly string[],
    subprotocol: string | undefined,
  ): boolean {
    return subprotocol === undefined
      ? protocols.length === 0
      : protocols.includes(subprotocol);
  }
}
