/**
 * Why a connection closed, as a WebSocket close frame carries it.
 */
export interface SimWebSocketClose {
  readonly code: number;
  readonly reason: string;
}

/**
 * The client end of a simulated connection.
 *
 * API Gateway sends to a client through this without knowing what carries the
 * connection. The in-process client implements it, and a real socket can too.
 */
export interface SimWebSocketClient {
  /** Take a message API Gateway sent. */
  receive(message: string): void;

  /** Learn that the connection has closed, whichever end closed it. */
  closed(close: SimWebSocketClose): void;
}
