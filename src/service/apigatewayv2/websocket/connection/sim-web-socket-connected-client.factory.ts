import { AsyncMappedFactory } from "@kensio/part-factory";

import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../../../serve/http/web-socket/sim-aws-web-socket.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

interface SimWebSocketConnectedClientInput {
  readonly stageName: string;
  /** The user agent the client connects with, or undefined to send none. */
  readonly userAgent: string | undefined;
}

/**
 * Both ends of an open connection. The client holds one, and API Gateway names
 * the other by id.
 */
export interface SimWebSocketConnectedClient {
  readonly socket: SimAwsWebSocket;
  readonly connectionId: string;
}

/**
 * Connects a client to a stage of a simulated WebSocket API.
 */
export const simWebSocketConnectedClientFactory = new AsyncMappedFactory<
  SimWebSocketConnectedClientInput,
  SimWebSocketConnectedClient,
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({ stageName: "dev", userAgent: undefined }),
  async ({ stageName, userAgent }, { simAws, api }) => {
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/${stageName}`,
      userAgent === undefined ? {} : { headers: { "User-Agent": userAgent } },
    );
    const connection = api.connections.list().at(-1);
    assertDefined(connection, `The connection opened to ${api.apiId}`);

    return { socket, connectionId: connection.connectionId };
  },
);
