import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoAuthSession } from "../../user-pool/auth/sim-cognito-auth-session.js";
import {
  simCognitoCustomChallenge,
  type SimCognitoChallengeResult,
} from "../../user-pool/auth/sim-cognito-custom-auth-progress.js";
import type { SimCognitoCustomAuthTriggers } from "../../user-pool/trigger/sim-cognito-custom-auth-triggers.js";
import type { SimCognitoTriggerContext } from "../../user-pool/trigger/sim-cognito-trigger-context.js";
import { SimCognitoTriggerOccasion } from "../../user-pool/trigger/sim-cognito-trigger-occasion.js";
import type { SimCognitoAuthenticationOutput } from "./auth.command.js";
import {
  requireSimCognitoAuthentication,
  requireSimCognitoCustomChallenge,
} from "./sim-cognito-defined-challenge.js";
import type { SimCognitoFirstFactorRequest } from "./sim-cognito-first-factor-challenge.js";
import type { SimCognitoSignInCompletion } from "./sim-cognito-sign-in-completion.js";

interface SimCognitoCustomChallengeProperties {
  readonly triggers: SimCognitoCustomAuthTriggers;
  readonly completion: SimCognitoSignInCompletion;
  readonly clock: SimClock;
}

/**
 * A custom sign-in that has reached the point of asking what comes next.
 */
export interface SimCognitoCustomSignIn extends SimCognitoFirstFactorRequest {
  readonly results: readonly SimCognitoChallengeResult[];

  /** The `ClientMetadata` every request passes to `PostAuthentication`. */
  readonly clientMetadata?: Readonly<Record<string, string>> | undefined;

  /**
   * The `ClientMetadata` the challenge triggers and the token trigger read.
   * Only a challenge response has any, because real Cognito does not pass an
   * `InitiateAuth` request's on to them.
   */
  readonly responseMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * The step of a custom sign-in between one answer and the next challenge.
 *
 * The first request and every challenge response end here. The pool's
 * `DefineAuthChallenge` handler is asked what comes next, and says to issue
 * tokens, to refuse the sign-in or to put another challenge to the user.
 */
export class SimCognitoCustomChallenge {
  private readonly triggers: SimCognitoCustomAuthTriggers;
  private readonly completion: SimCognitoSignInCompletion;
  private readonly clock: SimClock;

  constructor(properties: SimCognitoCustomChallengeProperties) {
    this.triggers = properties.triggers;
    this.completion = properties.completion;
    this.clock = properties.clock;
  }

  private static contextOf(
    signIn: SimCognitoCustomSignIn,
  ): SimCognitoTriggerContext {
    const { pool, client, user, results, responseMetadata } = signIn;

    return {
      pool,
      client,
      user,
      clientMetadata: responseMetadata,
      customAuth: { results },
    };
  }

  /**
   * Do what the pool's `DefineAuthChallenge` handler says to do next.
   */
  async next(
    signIn: SimCognitoCustomSignIn,
  ): Promise<SimCognitoAuthenticationOutput> {
    const defined = await this.triggers.define(
      SimCognitoCustomChallenge.contextOf(signIn),
    );

    requireSimCognitoAuthentication(defined);

    if (defined.issueTokens) {
      return await this.completion.complete({
        ...signIn,
        occasion: SimCognitoTriggerOccasion.tokenGeneration,
        tokenClientMetadata: signIn.responseMetadata,
      });
    }

    requireSimCognitoCustomChallenge(defined);

    return await this.challenge(signIn);
  }

  private async challenge(
    signIn: SimCognitoCustomSignIn,
  ): Promise<SimCognitoAuthenticationOutput> {
    const { pool, client, user, results } = signIn;
    const challenge = await this.triggers.create(
      SimCognitoCustomChallenge.contextOf(signIn),
    );
    const session = new SimCognitoAuthSession({
      username: user.username,
      client,
      challengeName: simCognitoCustomChallenge,
      issuedAt: this.clock.now(),
      customAuth: { results, challenge },
    });

    pool.auth.addSession(session);

    return {
      $metadata: {},
      ChallengeName: simCognitoCustomChallenge,
      Session: session.id,
      ChallengeParameters: {
        USERNAME: user.username,
        ...challenge.publicParameters,
      },
    };
  }
}
