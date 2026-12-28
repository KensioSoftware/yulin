import {
  SimCognitoInvalidParameterException,
  SimCognitoResourceNotFoundException,
} from "../../error/sim-cognito.error.js";
import type { SimCognitoResourceServer } from "./sim-cognito-resource-server.js";

/**
 * The resource servers of one simulated user pool, keyed by identifier.
 */
export class SimCognitoResourceServerStore {
  private readonly servers = new Map<string, SimCognitoResourceServer>();

  /**
   * Every resource server in this pool, in creation order.
   */
  get all(): readonly SimCognitoResourceServer[] {
    return this.servers.values().toArray();
  }

  /**
   * Store a new resource server, refusing an identifier the pool already
   * holds.
   */
  add(server: SimCognitoResourceServer): void {
    if (this.servers.has(server.identifier)) {
      throw new SimCognitoInvalidParameterException(
        `${server.identifier} already exists in user pool ` +
          `${server.userPoolId}.`,
      );
    }

    this.servers.set(server.identifier, server);
  }

  /**
   * Forget a deleted resource server.
   */
  remove(server: SimCognitoResourceServer): void {
    this.servers.delete(server.identifier);
  }

  /**
   * Find a resource server by identifier.
   */
  find(identifier: string): SimCognitoResourceServer | undefined {
    return this.servers.get(identifier);
  }

  /**
   * Resolve a resource server by identifier, or refuse.
   */
  require(identifier: string): SimCognitoResourceServer {
    const found = this.find(identifier);

    if (found === undefined) {
      throw new SimCognitoResourceNotFoundException(
        `Resource server ${identifier} does not exist.`,
      );
    }

    return found;
  }

  /**
   * Whether any resource server in this pool defines a custom scope.
   */
  defines(scope: string): boolean {
    return this.all.some((server) => server.defines(scope));
  }
}
