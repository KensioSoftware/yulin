import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoOAuthError } from "../../error/sim-cognito-oauth.error.js";
import {
  isSimCognitoUnrevocableToken,
  revokeSimCognitoSession,
} from "../../user-pool/auth/sim-cognito-token-revocation.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoRevokeInput } from "./hosted-session.command.js";
import { SimCognitoHostedClient } from "./sim-cognito-hosted-client.js";

/**
 * The `/oauth2/revoke` endpoint of a pool's hosted domain.
 *
 * This is `RevokeToken` for an application that talks OAuth to the pool. The
 * app client authenticates the way it does at the token endpoint.
 */
export class SimCognitoRevokeEndpoint {
  private readonly hostedClient = new SimCognitoHostedClient();
  private readonly clock: SimClock;

  constructor(properties: { readonly clock: SimClock }) {
    this.clock = properties.clock;
  }

  /**
   * Revoke the refresh token a request carries.
   */
  handle(pool: SimCognitoUserPool, input: SimCognitoRevokeInput): void {
    const client = this.hostedClient.forToken(
      pool,
      input.client_id,
      input.client_secret,
    );
    const { token } = input;

    if (token === undefined || token === "") {
      throw new SimCognitoOAuthError({
        code: "invalid_request",
        description: "token is required: the refresh token to revoke",
        redirectable: false,
      });
    }

    if (!client.revokesTokens) {
      throw new SimCognitoOAuthError({
        code: "invalid_request",
        description: `App client ${client.id} has token revocation disabled`,
        redirectable: false,
      });
    }

    if (isSimCognitoUnrevocableToken(token)) {
      throw new SimCognitoOAuthError({
        code: "unsupported_token_type",
        description: "Only a refresh token can be revoked",
        redirectable: false,
      });
    }

    revokeSimCognitoSession({ pool, client, token, now: this.clock.now() });
  }
}
