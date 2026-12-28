import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";

/**
 * How many parts a JWT has. An access token and an id token are JWTs, and a
 * refresh token here is one opaque string.
 */
const jwtParts = 3;

interface SimCognitoTokenRevocationRequest {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly token: string;
  readonly now: Date;
}

/**
 * Whether a token presented for revocation is of a kind that cannot be
 * revoked. Real Cognito revokes refresh tokens only.
 */
export function isSimCognitoUnrevocableToken(token: string): boolean {
  return token.split(".").length === jwtParts;
}

/**
 * End the session a refresh token belongs to.
 *
 * `RevokeToken` and `/oauth2/revoke` both come here once they have
 * authenticated the app client. A token the pool never issued to that client
 * changes nothing and is reported as a success, as real Cognito documents for
 * the endpoint.
 */
export function revokeSimCognitoSession(
  request: SimCognitoTokenRevocationRequest,
): void {
  const { pool, client, token, now } = request;
  const issued = pool.auth.findRefreshToken(token);

  if (issued?.isFor(client.id) !== true || issued.originId === undefined) {
    return;
  }

  pool.auth.revokeSession(issued.originId, now);
}
