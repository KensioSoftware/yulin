import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import { simCognitoCustomChallenge } from "../../user-pool/auth/sim-cognito-custom-auth-progress.js";
import {
  requireSimCognitoReadyToSignIn,
  requireSimCognitoSignInUser,
} from "../../user-pool/auth/sim-cognito-sign-in.js";
import type { SimCognitoUserPoolTriggers } from "../../user-pool/trigger/sim-cognito-user-pool-triggers.js";
import type { SimCognitoAuthenticationOutput } from "./auth.command.js";
import type { SimCognitoAuthResolver } from "./sim-cognito-auth-resolver.js";
import type { SimCognitoCustomChallenge } from "./sim-cognito-custom-challenge.js";
import type { SimCognitoAuthRequest } from "./sim-cognito-password-sign-in.js";

interface SimCognitoCustomAuthSignInProperties {
  readonly authResolver: SimCognitoAuthResolver;
  readonly challenge: SimCognitoCustomChallenge;
  readonly triggers: SimCognitoUserPoolTriggers;
}

/**
 * Custom sign-in, which is the `CUSTOM_AUTH` flow.
 *
 * The user says who it is and the pool's own functions decide everything after
 * that. A password never comes into it, because the variant that checks one
 * first does it over SRP.
 */
export class SimCognitoCustomAuthSignIn {
  private readonly authResolver: SimCognitoAuthResolver;
  private readonly challenge: SimCognitoCustomChallenge;
  private readonly triggers: SimCognitoUserPoolTriggers;

  constructor(properties: SimCognitoCustomAuthSignInProperties) {
    this.authResolver = properties.authResolver;
    this.challenge = properties.challenge;
    this.triggers = properties.triggers;
  }

  /**
   * Refuse a flow that starts by checking a password over SRP.
   */
  private static refuseSrp(request: SimCognitoAuthRequest): void {
    const first = request.parameters.find("CHALLENGE_NAME");

    if (first !== undefined && first !== simCognitoCustomChallenge) {
      throw new SimCognitoInvalidParameterException(
        `CHALLENGE_NAME '${first}' is not simulated: a CUSTOM_AUTH sign-in ` +
          `here starts with ${simCognitoCustomChallenge}, and checking a ` +
          `password over SRP first is not implemented`,
      );
    }
  }

  /**
   * Start a custom sign-in, or refuse a user that cannot sign in at all.
   */
  async handle(
    request: SimCognitoAuthRequest,
  ): Promise<SimCognitoAuthenticationOutput> {
    const { pool, client, parameters, clientMetadata } = request;

    this.triggers.customAuth.requireConfigured(pool);
    SimCognitoCustomAuthSignIn.refuseSrp(request);

    const username = this.authResolver.username(client, parameters);
    const user = requireSimCognitoSignInUser(pool, client, username);

    await this.triggers.preAuthentication({
      pool,
      client,
      user,
      clientMetadata,
    });

    requireSimCognitoReadyToSignIn(user);

    return await this.challenge.next({
      pool,
      client,
      user,
      results: [],
      clientMetadata,
    });
  }
}
