import { once } from "node:events";
import http from "node:http";
import { text } from "node:stream/consumers";

import { simAwsLocalConfig } from "../../src/serve/http/local-server/sim-aws-local.config.js";

const answerWaitMs = 5000;

interface LocalWebSocketClose {
  readonly code: number;
  readonly reason: string;
}

/**
 * A client of the local server, on the `WebSocket` Node.js ships. It keeps
 * what it is sent.
 */
export class LocalWebSocket {
  readonly socket: WebSocket;
  readonly messages: string[] = [];
  readonly closed: Promise<LocalWebSocketClose>;
  readonly #opened: Promise<undefined>;

  constructor(url: URL, protocols: string[] = []) {
    this.socket = new WebSocket(url, protocols);
    this.socket.addEventListener("message", ({ data }) => {
      this.messages.push(String(data));
    });
    this.closed = new Promise((resolve) => {
      this.socket.addEventListener("close", ({ code, reason }) => {
        resolve({ code, reason });
      });
    });
    this.#opened = new Promise((resolve) => {
      this.socket.addEventListener("open", () => {
        resolve(undefined);
      });
    });
  }

  /**
   * Connect, and fail if the connection closes before it opens.
   */
  static async open(url: URL, protocols?: string[]): Promise<LocalWebSocket> {
    const client = new LocalWebSocket(url, protocols);
    const close = await Promise.race([client.#opened, client.closed]);

    if (close !== undefined) {
      throw new Error(`WebSocket did not open: ${String(close.code)}`);
    }

    return client;
  }

  /**
   * Wait until this many messages have arrived.
   */
  async received(count: number): Promise<readonly string[]> {
    while (this.messages.length < count) {
      // oxlint-disable-next-line no-await-in-loop -- one message at a time
      await once(this.socket, "message", {
        signal: AbortSignal.timeout(answerWaitMs),
      });
    }

    return this.messages;
  }
}

/** The headers a client opens a WebSocket with. */
export const upgradeHeaders = {
  Connection: "Upgrade",
  Upgrade: "websocket",
  "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
  "Sec-WebSocket-Version": "13",
};

/**
 * Ask for an upgrade that is going to be refused, and read the HTTP response.
 * A `WebSocket` client is told neither its status nor its body.
 */
export async function refusedUpgrade(
  url: URL,
  headers: http.OutgoingHttpHeaders = upgradeHeaders,
): Promise<Response> {
  const request = http.get({
    host: simAwsLocalConfig.loopbackAddress,
    port: url.port,
    path: `${url.pathname}${url.search}`,
    headers: { Host: url.host, ...headers },
  });
  const [response] = (await once(request, "response", {
    signal: AbortSignal.timeout(answerWaitMs),
  })) as [http.IncomingMessage];

  return new Response(await text(response), {
    status: response.statusCode ?? 0,
  });
}
