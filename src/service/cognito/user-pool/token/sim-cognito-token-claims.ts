import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoGroupConfiguration } from "./sim-cognito-group-configuration.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";

export type SimCognitoClaimValue =
  | string
  | number
  | boolean
  | readonly unknown[]
  | Readonly<Record<string, unknown>>;

/**
 * The claims of one token, in the shape they are signed in.
 */
export type SimCognitoTokenClaims = Readonly<
  Record<string, SimCognitoClaimValue>
>;

export interface SimCognitoTokenClaimsProperties {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly user: SimCognitoUser;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
  /**
   * A fresh id for this token, which becomes its `jti` claim.
   */
  readonly tokenId: string;

  /**
   * The groups and roles the token carries, which are the user's own unless a
   * `PreTokenGeneration` handler replaced them.
   */
  readonly groups: SimCognitoGroupConfiguration;

  /**
   * The scopes the sign-in was granted, which an access token carries.
   *
   * A sign-in through the API is granted the one scope that authorizes the
   * pool's own self-service operations, and one through the hosted endpoints
   * is granted what the authorize request asked its app client for.
   */
  readonly scopes: readonly string[];

  /**
   * The `nonce` an authorize request carried, which the id token of that
   * sign-in repeats. A refreshed id token has none.
   */
  readonly nonce?: string | undefined;
}

/**
 * An instant as the whole seconds a token timestamp counts in.
 */
export function simCognitoEpochSeconds(instant: Date): number {
  return Math.floor(instant.getTime() / 1000);
}

/**
 * The claims a simulated id token and access token share.
 *
 * `sub` is the same on both, as it is on real Cognito, so code keying on it
 * gets the same user whichever token it read.
 */
export class SimCognitoSharedTokenClaims {
  private readonly properties: SimCognitoTokenClaimsProperties;

  constructor(properties: SimCognitoTokenClaimsProperties) {
    this.properties = properties;
  }

  /**
   * The claims every token from this pool carries.
   */
  build(): SimCognitoTokenClaims {
    const { pool, user, issuedAt, expiresAt, tokenId } = this.properties;

    return {
      sub: user.sub,
      iss: pool.issuerUrl,
      auth_time: simCognitoEpochSeconds(issuedAt),
      iat: simCognitoEpochSeconds(issuedAt),
      exp: simCognitoEpochSeconds(expiresAt),
      jti: tokenId,
    };
  }
}
