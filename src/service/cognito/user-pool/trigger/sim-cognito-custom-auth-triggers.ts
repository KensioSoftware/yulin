import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import type { SimCognitoCreatedChallenge } from "../auth/sim-cognito-custom-auth-progress.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import {
  readSimCognitoAnswerCorrect,
  readSimCognitoCreatedChallenge,
  readSimCognitoDefinedChallenge,
  type SimCognitoDefinedChallenge,
} from "./sim-cognito-custom-auth-answer.js";
import type { SimCognitoTriggerContext } from "./sim-cognito-trigger-context.js";
import type { SimCognitoTriggerInvocation } from "./sim-cognito-trigger-invocation.js";
import type { SimCognitoTriggerName } from "./sim-cognito-trigger-name.js";
import { SimCognitoTriggerOccasion } from "./sim-cognito-trigger-occasion.js";

const customAuthTriggers: readonly SimCognitoTriggerName[] = [
  "DefineAuthChallenge",
  "CreateAuthChallenge",
  "VerifyAuthChallengeResponse",
];

/**
 * Runs the three triggers a custom authentication flow is made of.
 *
 * `DefineAuthChallenge` decides what happens next, `CreateAuthChallenge` makes
 * the challenge it asked for, and `VerifyAuthChallengeResponse` judges the
 * answer.
 */
export class SimCognitoCustomAuthTriggers {
  private readonly invocation: SimCognitoTriggerInvocation;

  constructor(invocation: SimCognitoTriggerInvocation) {
    this.invocation = invocation;
  }

  /**
   * Refuse a custom sign-in to a pool that is missing one of the triggers.
   *
   * All three are looked for before any of them runs. AWS documents that a
   * missing one breaks the flow. They are looked for again at every step,
   * because a pool can be updated while a user is holding a challenge.
   */
  requireConfigured(pool: SimCognitoUserPool): void {
    const missing = customAuthTriggers.filter(
      (trigger) => pool.settings.lambdaConfig.find(trigger) === undefined,
    );

    if (missing.length > 0) {
      throw new SimCognitoInvalidParameterException(
        `Custom auth lambda trigger is not configured for the user pool: ` +
          `${pool.id} has no ${missing.join(" or ")} in its LambdaConfig`,
      );
    }
  }

  /**
   * Ask what the sign-in does next.
   */
  async define(
    context: SimCognitoTriggerContext,
  ): Promise<SimCognitoDefinedChallenge> {
    return readSimCognitoDefinedChallenge(
      await this.run(SimCognitoTriggerOccasion.defineAuthChallenge, context),
    );
  }

  /**
   * Ask for the challenge to put to the user.
   */
  async create(
    context: SimCognitoTriggerContext,
  ): Promise<SimCognitoCreatedChallenge> {
    return readSimCognitoCreatedChallenge(
      await this.run(SimCognitoTriggerOccasion.createAuthChallenge, context),
    );
  }

  /**
   * Ask whether the user's answer was right.
   */
  async verify(context: SimCognitoTriggerContext): Promise<boolean> {
    return readSimCognitoAnswerCorrect(
      await this.run(
        SimCognitoTriggerOccasion.verifyAuthChallengeResponse,
        context,
      ),
    );
  }

  private async run(
    occasion: SimCognitoTriggerOccasion,
    context: SimCognitoTriggerContext,
  ): Promise<unknown> {
    this.requireConfigured(context.pool);

    return await this.invocation.run(occasion, context);
  }
}
