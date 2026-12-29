import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { simCognitoCustomChallenge } from "../../user-pool/auth/sim-cognito-custom-auth-progress.js";
import { spendSimCognitoAuthSession } from "../../user-pool/auth/sim-cognito-spent-session.js";
import type { SimCognitoCustomAuthTriggers } from "../../user-pool/trigger/sim-cognito-custom-auth-triggers.js";
import type { SimCognitoAuthenticationOutput } from "./auth.command.js";
import { requireSimCognitoAnsweringUser } from "./sim-cognito-answering-user.js";
import type { SimCognitoAuthResolver } from "./sim-cognito-auth-resolver.js";
import type { SimCognitoCustomChallenge } from "./sim-cognito-custom-challenge.js";
import type { SimCognitoChallengeResponseRequest } from "./sim-cognito-new-password-response.js";

interface SimCognitoCustomChallengeResponseProperties {
  readonly authResolver: SimCognitoAuthResolver;
  readonly challenge: SimCognitoCustomChallenge;
  readonly triggers: SimCognitoCustomAuthTriggers;
  readonly clock: SimClock;
}

/**
 * Answering a `CUSTOM_CHALLENGE`.
 *
 * The pool's `VerifyAuthChallengeResponse` handler judges the answer, and the
 * verdict joins the results `DefineAuthChallenge` reads. A wrong answer is a
 * result like any other. Whether the user gets another try is for
 * `DefineAuthChallenge` to say.
 */
export class SimCognitoCustomChallengeResponse {
  private readonly authResolver: SimCognitoAuthResolver;
  private readonly challenge: SimCognitoCustomChallenge;
  private readonly triggers: SimCognitoCustomAuthTriggers;
  private readonly clock: SimClock;

  constructor(properties: SimCognitoCustomChallengeResponseProperties) {
    this.authResolver = properties.authResolver;
    this.challenge = properties.challenge;
    this.triggers = properties.triggers;
    this.clock = properties.clock;
  }

  /**
   * Have the answer judged, and go on to whatever comes next.
   */
  async handle(
    request: SimCognitoChallengeResponseRequest,
  ): Promise<SimCognitoAuthenticationOutput> {
    const { pool, client, parameters, clientMetadata } = request;
    const { session, user } = requireSimCognitoAnsweringUser(
      this.authResolver,
      { ...request, challengeName: simCognitoCustomChallenge },
      this.clock.now(),
    );
    const { results, challenge } = session.requireCustomAuth();
    const judged = {
      pool,
      client,
      user,
      clientMetadata,
      customAuth: {
        results,
        privateParameters: challenge.privateParameters,
        answer: parameters.require("ANSWER"),
      },
    };
    const correct = await spendSimCognitoAuthSession(
      pool.auth,
      session,
      async () => await this.triggers.verify(judged),
    );

    return await this.challenge.next({
      pool,
      client,
      user,
      results: [
        ...results,
        {
          challengeName: simCognitoCustomChallenge,
          challengeResult: correct,
          ...(challenge.metadata !== undefined && {
            challengeMetadata: challenge.metadata,
          }),
        },
      ],
      clientMetadata,
      responseMetadata: clientMetadata,
    });
  }
}
