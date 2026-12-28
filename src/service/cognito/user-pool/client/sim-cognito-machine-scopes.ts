import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import { isSimCognitoSystemScope } from "./sim-cognito-oauth-grants.js";
import type { SimCognitoUserPoolClient } from "./sim-cognito-user-pool-client.js";

interface SimCognitoMachineScopesProperties {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly requested: readonly string[];
}

/**
 * The scopes an application asked for on a token of its own.
 *
 * Only custom scopes reach one of these tokens. The system scopes describe a
 * user, and there is no user here. An application that asks for none gets every
 * custom scope its app client allows.
 */
export class SimCognitoMachineScopes {
  /** The scopes the token carries. */
  public readonly granted: readonly string[];

  /** The first scope asked for that nothing in the pool defines. */
  public readonly unknown: string | undefined;

  /** The first scope asked for that the app client is not allowed. */
  public readonly notAllowed: string | undefined;

  constructor(properties: SimCognitoMachineScopesProperties) {
    const { pool, client, requested } = properties;
    const { resourceServers } = pool.auth;
    const allowed = client.oauth.scopes.filter(
      (scope) => !isSimCognitoSystemScope(scope),
    );
    const refused = requested.filter((scope) => !allowed.includes(scope));

    // A scope the client was allowed before its resource server went away is
    // left off the token without a refusal, as real Cognito leaves it off.
    this.granted = (requested.length === 0 ? allowed : requested).filter(
      (scope) => resourceServers.defines(scope),
    );
    this.unknown = refused.find((scope) => !resourceServers.defines(scope));
    this.notAllowed = refused.find((scope) => resourceServers.defines(scope));
  }
}
