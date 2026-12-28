import { randomBytes, randomUUID } from "node:crypto";

import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";

/**
 * How many bytes a refresh token carries.
 *
 * A real refresh token is an opaque string rather than a JWT, so this is one
 * too. What it means is held on the pool that issued it, which is where
 * `REFRESH_TOKEN_AUTH` looks it up.
 */
const refreshTokenBytes = 48;

/**
 * The moment tokens are signed at, and the sign-in they go back to.
 */
export interface SimCognitoTokenOrigin {
  readonly issuedAt: Date;

  /**
   * What every token of one session shares, and what revoking the session goes
   * by. An app client with token revocation off gives its sessions none.
   */
  readonly originId: string | undefined;
}

/**
 * The origin of a new sign-in through an app client.
 */
export function newSimCognitoTokenOrigin(
  client: SimCognitoUserPoolClient,
  issuedAt: Date,
): SimCognitoTokenOrigin {
  return {
    issuedAt,
    originId: client.revokesTokens ? randomUUID() : undefined,
  };
}

/**
 * Mint an opaque refresh token, as real Cognito's is opaque.
 */
export function mintSimCognitoRefreshToken(): string {
  return randomBytes(refreshTokenBytes).toString("base64url");
}
