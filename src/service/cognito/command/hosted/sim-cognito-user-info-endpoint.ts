import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoOAuthError } from "../../error/sim-cognito-oauth.error.js";
import type { SimCognitoIssuedToken } from "../../user-pool/auth/sim-cognito-issued-token.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import { requireSimCognitoUsername } from "../../user-pool/user/sim-cognito-username.js";
import type { SimCognitoUserInfoOutput } from "./hosted-session.command.js";
import { simCognitoUserInfoReturns } from "./sim-cognito-user-info-scopes.js";

const openIdScope = "openid";

/**
 * The `/oauth2/userInfo` endpoint of a pool's hosted domain.
 *
 * The access token is the whole request. It has to carry the `openid` scope,
 * so a token from an API sign-in is refused, as it is on real Cognito.
 */
export class SimCognitoUserInfoEndpoint {
  private readonly clock: SimClock;

  constructor(properties: { readonly clock: SimClock }) {
    this.clock = properties.clock;
  }

  /**
   * The attributes of the user an access token was issued to.
   */
  handle(
    pool: SimCognitoUserPool,
    accessToken: string | undefined,
  ): SimCognitoUserInfoOutput {
    if (accessToken === undefined) {
      throw new SimCognitoOAuthError({
        code: "invalid_request",
        description: "Bad OAuth2 request at UserInfo Endpoint",
        redirectable: false,
      });
    }

    const token = this.honoured(pool, accessToken);
    const user = pool.requireUser(requireSimCognitoUsername(token.username));
    // The attributes a user is described with, and not only the stored ones: a
    // federated user's `identities` is among them.
    const attributes = user.attributes
      .map(({ Name: name = "", Value: value = "" }) => [name, value] as const)
      .filter(([name]) => simCognitoUserInfoReturns(token.scopes ?? [], name));

    return {
      sub: user.sub,
      ...Object.fromEntries(attributes),
      username: user.username,
    };
  }

  private honoured(
    pool: SimCognitoUserPool,
    accessToken: string,
  ): SimCognitoIssuedToken {
    const token = pool.auth.findAccessToken(accessToken);

    if (
      token?.scopes?.includes(openIdScope) !== true ||
      token.isExpiredAt(this.clock.now())
    ) {
      throw new SimCognitoOAuthError({
        code: "invalid_token",
        description:
          "Access token is expired, disabled, or deleted, or the user has " +
          "globally signed out.",
        redirectable: false,
      });
    }

    return token;
  }
}
