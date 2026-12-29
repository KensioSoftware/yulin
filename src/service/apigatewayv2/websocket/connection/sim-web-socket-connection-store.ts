import type { SimWebSocketConnection } from "./sim-web-socket-connection.js";

/**
 * The connections open to one WebSocket API, keyed by connection id.
 */
export class SimWebSocketConnectionStore {
  private readonly connections = new Map<string, SimWebSocketConnection>();

  /**
   * Hold a connection that has opened.
   */
  add(connection: SimWebSocketConnection): void {
    this.connections.set(connection.connectionId, connection);
  }

  /**
   * Find an open connection by id.
   */
  find(connectionId: string): SimWebSocketConnection | undefined {
    return this.connections.get(connectionId);
  }

  /**
   * Forget a connection that has closed, and say whether it was open.
   */
  remove(connectionId: string): boolean {
    return this.connections.delete(connectionId);
  }

  /**
   * List every open connection, in the order they opened.
   */
  list(): SimWebSocketConnection[] {
    return this.connections.values().toArray();
  }
}
