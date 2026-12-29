import { SimPayload1ResponseBuilder } from "../../../../serve/payload-1/sim-payload-1-response-builder.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import type { SimWebSocketAuthorizationRefusal } from "./auth/sim-web-socket-authorization.js";
import type { SimWebSocketInvocation } from "./sim-web-socket-integration-invocation.js";

const subprotocolHeader = "sec-websocket-protocol";

/**
 * How API Gateway answered a client asking to connect.
 *
 * A refusal is an HTTP response to the upgrade request. An accepted client
 * may have been given one of the subprotocols it offered.
 */
export type SimWebSocketHandshake =
  | {
      readonly kind: "accepted";
      readonly connection: SimWebSocketConnection;
      readonly subprotocol?: string | undefined;
    }
  | {
      readonly kind: "refused";
      readonly statusCode: number;
      readonly body: string;
      /** The error API Gateway refused with. A function's refusal has none. */
      readonly message?: string;
    };

/**
 * The error API Gateway sends in place of a route's result.
 *
 * AWS documents that a client gets an error and does not document its body.
 * This shape is inferred, for each of the messages sent with it.
 */
export function simWebSocketErrorBody(
  message: string,
  connection: SimWebSocketConnection,
  requestId: string,
): string {
  return JSON.stringify({
    message,
    connectionId: connection.connectionId,
    requestId,
  });
}

/**
 * Refuse a client by what its `$connect` route's authorization decided.
 */
export function simWebSocketUnauthorized(
  connection: SimWebSocketConnection,
  requestId: string,
  refusal: SimWebSocketAuthorizationRefusal,
): SimWebSocketHandshake {
  return {
    kind: "refused",
    statusCode: refusal.statusCode,
    body: simWebSocketErrorBody(refusal.message, connection, requestId),
    message: refusal.message,
  };
}

/**
 * Refuse a client before any connection was made for it.
 */
export function simWebSocketRefused(
  statusCode: number,
  message: string,
): SimWebSocketHandshake {
  return {
    kind: "refused",
    statusCode,
    body: JSON.stringify({ message }),
    message,
  };
}

/**
 * Accept or refuse a client by what its `$connect` route made of it.
 *
 * A status outside the 200s reaches the client as the status of the upgrade.
 * A function that throws, or answers with no status, is a 502. One that could
 * not be invoked is a 500.
 */
export function simWebSocketAccepted(
  connection: SimWebSocketConnection,
  invocation: SimWebSocketInvocation,
): SimWebSocketHandshake {
  if (invocation.kind === "uninvokable") {
    return simWebSocketRefused(500, "Internal server error");
  }

  const result = invocation.kind === "answered" ? invocation.result : undefined;

  if (!new SimPayload1ResponseBuilder().isStructuredResult(result)) {
    return simWebSocketRefused(502, "Internal server error");
  }

  const { statusCode } = result;

  if (statusCode < 200 || statusCode > 299) {
    return { kind: "refused", statusCode, body: "" };
  }

  // multiValueHeaders wins for a name in both maps.
  const subprotocol = [
    ...Object.entries(result.multiValueHeaders ?? {}),
    ...Object.entries(result.headers ?? {}),
  ].find(([name]) => name.toLowerCase() === subprotocolHeader)?.[1];

  return {
    kind: "accepted",
    connection,
    ...(subprotocol !== undefined && { subprotocol: String(subprotocol) }),
  };
}
