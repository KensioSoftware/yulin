import { randomUUID } from "node:crypto";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoIssuedToken } from "../auth/sim-cognito-issued-token.js";
import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoTriggerOccasion } from "../trigger/sim-cognito-trigger-occasion.js";
import type { SimCognitoUserPoolTriggers } from "../trigger/sim-cognito-user-pool-triggers.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import {
  SimCognitoAccessToken,
  simCognitoUserPoolAdminScope,
} from "./sim-cognito-access-token.js";
import { SimCognitoGroupConfiguration } from "./sim-cognito-group-configuration.js";
import { SimCognitoIdToken } from "./sim-cognito-id-token.js";
import {
  mintSimCognitoRefreshToken,
  newSimCognitoTokenOrigin,
  type SimCognitoTokenOrigin,
} from "./sim-cognito-token-origin.js";

/**
 * The tokens one authentication produced.
 *
 * `refreshToken` is absent from a token refresh, because real Cognito answers
 * `REFRESH_TOKEN_AUTH` with a new access and id token and no new refresh
 * token.
 */
export interface SimCognitoIssuedTokens {
  readonly idToken: string;
  readonly accessToken: string;
  readonly refreshToken?: string | undefined;
  readonly expiresIn: number;
}

interface SimCognitoTokenIssuerProperties {
  readonly clock: SimClock;
  readonly triggers: SimCognitoUserPoolTriggers;
}

interface SimCognitoIssueTokensProperties {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly user: SimCognitoUser;

  /**
   * What the pool is issuing tokens for, which is what a `PreTokenGeneration`
   * handler reads as its `triggerSource`.
   */
  readonly occasion: SimCognitoTriggerOccasion;

  /**
   * The `ClientMetadata` the request carried, which reaches the token trigger
   * from a challenge response and from nowhere else, as on real Cognito.
   */
  readonly clientMetadata?: Readonly<Record<string, string>> | undefined;

  /**
   * The scopes a hosted sign-in was granted, which reach the access token's
   * `scope` claim. A sign-in through the API grants none of its own.
   */
  readonly scopes?: readonly string[] | undefined;

  /**
   * Refuses a refresh whose token has been revoked since it was presented.
   *
   * It runs once the token trigger has answered, because a revocation can
   * arrive while the pool is waiting for that.
   */
  readonly requireLive?: (() => void) | undefined;

  /**
   * The `nonce` an authorize request carried, which the id token of that
   * sign-in repeats. A refreshed id token has none.
   */
  readonly nonce?: string | undefined;
}

/**
 * Reissuing tokens for a refresh token the caller presented.
 */
interface SimCognitoRefreshTokensProperties extends SimCognitoIssueTokensProperties {
  /**
   * The refresh token the request was made with, which a rotating app client
   * spends and replaces.
   */
  readonly spent: SimCognitoIssuedToken;
  readonly requireLive: () => void;
}

/**
 * Issues the tokens a successful authentication answers with.
 *
 * Every timestamp comes from the simulation's clock rather than from
 * `new Date()`, so advancing simulated time expires a token that was valid
 * before it, and a test can exercise the expiry handling it would otherwise
 * have to wait an hour for.
 *
 * What it issues is remembered on the pool, because the pool is what a refresh
 * or a sign-out presents a token back to.
 *
 * The pool's `PreTokenGeneration` trigger runs here, because this is where the
 * claims of a token are settled. It runs on a refresh as well as on a sign-in,
 * so a claim a handler changed between the two is not stale on the reissued
 * token.
 */
export class SimCognitoTokenIssuer {
  private readonly clock: SimClock;
  private readonly triggers: SimCognitoUserPoolTriggers;

  constructor(properties: SimCognitoTokenIssuerProperties) {
    this.clock = properties.clock;
    this.triggers = properties.triggers;
  }

  private static expiryOf(issuedAt: Date, seconds: number): Date {
    return new Date(issuedAt.getTime() + seconds * 1000);
  }

  /**
   * Sign an id token and an access token for a user, and mint a refresh
   * token to go with them.
   *
   * The two JWTs last as long as the app client says, which is an hour each
   * unless the client was created with its own validity, and the refresh token
   * lasts the thirty days real Cognito gives one by default.
   *
   * The refresh token is minted after the JWTs are signed, so a
   * `PreTokenGeneration` handler that refuses the request leaves the pool
   * holding no token from a sign-in that never answered with one.
   */
  async issue(
    properties: SimCognitoIssueTokensProperties,
  ): Promise<SimCognitoIssuedTokens> {
    const { pool, client, user } = properties;
    const issuedAt = this.clock.now();
    const origin = newSimCognitoTokenOrigin(client, issuedAt);
    const signed = await this.signTokens(properties, origin);
    const refreshToken = mintSimCognitoRefreshToken();

    pool.auth.addRefreshToken(
      new SimCognitoIssuedToken({
        value: refreshToken,
        username: user.username,
        clientId: client.id,
        ...origin,
        expiresAt: SimCognitoTokenIssuer.expiryOf(
          issuedAt,
          client.tokenValidity.refreshToken.seconds,
        ),
        // A hosted sign-in was granted scopes, and the tokens a refresh hands
        // out later carry the same ones.
        scopes: properties.scopes,
      }),
    );

    return { ...signed, refreshToken };
  }

  /**
   * Sign an id token and an access token with no refresh token beside them.
   *
   * An implicit grant is issued this way, because real Cognito hands a browser
   * no refresh token. The two tokens share a new session.
   */
  async issueUnrefreshable(
    properties: SimCognitoIssueTokensProperties,
  ): Promise<SimCognitoIssuedTokens> {
    return await this.signTokens(
      properties,
      newSimCognitoTokenOrigin(properties.client, this.clock.now()),
    );
  }

  /**
   * Sign fresh tokens for a refresh token the caller presented.
   *
   * Whether a new refresh token comes back is the app client's to decide. A
   * rotating client hands one out and spends the token that bought it, and a
   * client with rotation off answers with the two JWTs alone, leaving the
   * caller the refresh token it already has until that expires.
   */
  async refresh(
    properties: SimCognitoRefreshTokensProperties,
  ): Promise<SimCognitoIssuedTokens> {
    const rotation = properties.client.refreshTokenRotation;

    if (!rotation.enabled) {
      return await this.signTokens(properties, {
        issuedAt: this.clock.now(),
        originId: properties.spent.originId,
      });
    }

    return await this.rotate(properties, rotation.retryGracePeriodSeconds);
  }

  /**
   * Sign fresh tokens and rotate the refresh token that bought them.
   *
   * The replacement runs out when the token it replaced would have, so a
   * rotating session ends at the app client's `RefreshTokenValidity` however
   * often it was renewed. The spent token is revoked after the replacement is
   * stored, so it stays refusable for the grace period rather than being
   * swept away with the tokens that have already run out.
   */
  private async rotate(
    properties: SimCognitoRefreshTokensProperties,
    gracePeriodSeconds: number,
  ): Promise<SimCognitoIssuedTokens> {
    const { pool, spent } = properties;
    const { originId } = spent;
    const issuedAt = this.clock.now();
    const signed = await this.signTokens(properties, { issuedAt, originId });

    // Checked again, because a revocation can land between the two stores.
    properties.requireLive();

    const refreshToken = mintSimCognitoRefreshToken();

    pool.auth.addRefreshToken(spent.replacedBy(refreshToken, issuedAt));
    pool.auth.revokeRefreshTokenAt(
      spent,
      SimCognitoTokenIssuer.expiryOf(issuedAt, gracePeriodSeconds),
    );

    return { ...signed, refreshToken };
  }

  private async signTokens(
    properties: SimCognitoIssueTokensProperties,
    origin: SimCognitoTokenOrigin,
  ): Promise<SimCognitoIssuedTokens> {
    const { pool, client, user } = properties;
    const { issuedAt } = origin;
    const granted = properties.scopes ?? [simCognitoUserPoolAdminScope];
    const override = await this.triggers.preTokenGeneration(
      properties.occasion,
      { ...properties, scopes: granted },
    );

    properties.requireLive?.();

    const scopes = override.scopes.applyTo(granted);
    const groups =
      override.groups ??
      SimCognitoGroupConfiguration.of(pool.groupsOf(user.username));
    const accessTokenSeconds = client.tokenValidity.accessToken.seconds;
    const accessTokenExpiresAt = SimCognitoTokenIssuer.expiryOf(
      issuedAt,
      accessTokenSeconds,
    );

    const idToken = new SimCognitoIdToken({
      ...properties,
      ...origin,
      groups,
      scopes,
      expiresAt: SimCognitoTokenIssuer.expiryOf(
        issuedAt,
        client.tokenValidity.idToken.seconds,
      ),
      tokenId: randomUUID(),
    });

    const accessToken = new SimCognitoAccessToken({
      ...properties,
      ...origin,
      groups,
      scopes,
      expiresAt: accessTokenExpiresAt,
      tokenId: randomUUID(),
    });

    const signedAccessToken = pool.signingKey.sign(
      override.accessToken.applyTo(accessToken.claims()),
    );

    pool.auth.addAccessToken(
      new SimCognitoIssuedToken({
        value: signedAccessToken,
        username: user.username,
        clientId: client.id,
        ...origin,
        expiresAt: accessTokenExpiresAt,
        // The pool records what the token carries, because an operation a user
        // performs on itself is refused unless the scope allows it, and the
        // record is what the pool reads rather than the signed claims.
        scopes,
      }),
    );

    return {
      idToken: pool.signingKey.sign(override.idToken.applyTo(idToken.claims())),
      accessToken: signedAccessToken,
      expiresIn: accessTokenSeconds,
    };
  }
}
