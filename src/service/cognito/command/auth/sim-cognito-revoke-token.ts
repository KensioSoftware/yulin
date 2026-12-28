import type { SimClock } from "../../../../util/clock/sim-clock.js";
import {
  SimCognitoUnauthorizedException,
  SimCognitoUnsupportedOperationException,
  SimCognitoUnsupportedTokenTypeException,
} from "../../error/sim-cognito-revocation.error.js";
import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import {
  isSimCognitoUnrevocableToken,
  revokeSimCognitoSession,
} from "../../user-pool/auth/sim-cognito-token-revocation.js";
import type { SimCognitoClientInPool } from "../../user-pool/sim-cognito-user-pool-store.js";
import type { SimCognitoUserPoolStore } from "../../user-pool/sim-cognito-user-pool-store.js";
import { requireSimCognitoUserPoolClientId } from "../../user-pool/client/sim-cognito-user-pool-client-id.js";
import type {
  SimRevokeTokenCommand,
  SimRevokeTokenCommandInput,
  SimRevokeTokenCommandOutput,
} from "./revoke-token.command.js";

interface SimCognitoRevokeTokenProperties {
  readonly pools: SimCognitoUserPoolStore;
  readonly clock: SimClock;
}

/**
 * The RevokeToken command.
 *
 * It ends one session, where `GlobalSignOut` ends every session a user has.
 * The refresh token stops working, and so does every access token issued with
 * it or from it. Real Cognito evaluates no IAM policy here. The app client's
 * secret is the only thing checked.
 */
export class SimCognitoRevokeToken {
  private readonly pools: SimCognitoUserPoolStore;
  private readonly clock: SimClock;

  constructor(properties: SimCognitoRevokeTokenProperties) {
    this.pools = properties.pools;
    this.clock = properties.clock;
  }

  /**
   * Revoke the refresh token a request carries.
   */
  handle(command: SimRevokeTokenCommand): SimRevokeTokenCommandOutput {
    const { input } = command;
    const { pool, client } = this.authenticated(input);
    const { Token: token } = input;

    if (!client.revokesTokens) {
      throw new SimCognitoUnsupportedOperationException(
        `App client ${client.id} has EnableTokenRevocation set to false`,
      );
    }

    if (token === undefined || token === "") {
      throw new SimCognitoInvalidParameterException(
        "RevokeToken needs a Token: the refresh token to revoke",
      );
    }

    if (isSimCognitoUnrevocableToken(token)) {
      throw new SimCognitoUnsupportedTokenTypeException(
        "RevokeToken takes a refresh token, and this is an access or id token",
      );
    }

    revokeSimCognitoSession({ pool, client, token, now: this.clock.now() });

    return { $metadata: {} };
  }

  private authenticated(
    input: SimRevokeTokenCommandInput,
  ): SimCognitoClientInPool {
    const found = this.pools.findClient(
      requireSimCognitoUserPoolClientId(input.ClientId),
    );
    const secret = found?.client.secret;

    if (
      found === undefined ||
      (secret !== undefined && secret !== input.ClientSecret)
    ) {
      throw new SimCognitoUnauthorizedException(
        `App client ${String(input.ClientId)} does not exist, or the ` +
          `ClientSecret is not the one it was given`,
      );
    }

    return found;
  }
}
