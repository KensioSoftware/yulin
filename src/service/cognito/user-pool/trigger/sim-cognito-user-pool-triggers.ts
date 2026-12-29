import { SimCognitoClaimsOverride } from "../token/sim-cognito-claims-override.js";
import { SimCognitoClaimsOverrideReader } from "../token/sim-cognito-claims-override-reader.js";
import { SimCognitoCustomAuthTriggers } from "./sim-cognito-custom-auth-triggers.js";
import { SimCognitoCustomMessage } from "./sim-cognito-custom-message.js";
import { SimCognitoPreSignUpResponse } from "./sim-cognito-pre-sign-up-response.js";
import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import {
  simCognitoMachineTokenEvent,
  type SimCognitoMachineTokenRequest,
} from "./sim-cognito-machine-token-event.js";
import type { SimCognitoTriggerContext } from "./sim-cognito-trigger-context.js";
import type { SimCognitoTriggerFunctions } from "./sim-cognito-trigger-functions.js";
import { SimCognitoTriggerInvocation } from "./sim-cognito-trigger-invocation.js";
import { SimCognitoTriggerOccasion } from "./sim-cognito-trigger-occasion.js";

interface SimCognitoUserPoolTriggersProperties {
  readonly functions: SimCognitoTriggerFunctions;
}

/**
 * Runs the Lambda triggers a simulated user pool names.
 *
 * One method per trigger, because each says something different about when it
 * fires and what the pool does with what the handler answered. Reaching the
 * function is the same for all of them, and lives in
 * `SimCognitoTriggerInvocation`.
 */
export class SimCognitoUserPoolTriggers {
  /** The three triggers a custom authentication flow is made of. */
  public readonly customAuth: SimCognitoCustomAuthTriggers;

  private readonly invocation: SimCognitoTriggerInvocation;
  private readonly claimsOverrides = new SimCognitoClaimsOverrideReader();

  constructor(properties: SimCognitoUserPoolTriggersProperties) {
    this.invocation = new SimCognitoTriggerInvocation(properties.functions);
    this.customAuth = new SimCognitoCustomAuthTriggers(this.invocation);
  }

  /**
   * Run the `PreSignUp` trigger, if the pool has one, and read its answer.
   *
   * This runs before the user is added to the pool, so a handler that throws
   * refuses the sign-up and leaves the pool without it, which is what the
   * trigger is for.
   *
   * The answer is read on every occasion and acted on by the caller. Real
   * Cognito ignores all three flags when the occasion is `AdminCreateUser`,
   * because that user is already past confirmation, so that caller reads the
   * answer and does nothing with it.
   */
  async preSignUp(
    occasion: SimCognitoTriggerOccasion,
    context: SimCognitoTriggerContext,
  ): Promise<SimCognitoPreSignUpResponse> {
    return new SimCognitoPreSignUpResponse(
      await this.invocation.run(occasion, context),
    );
  }

  /**
   * Run the `PostConfirmation` trigger, if the pool has one.
   *
   * This runs once the user is `CONFIRMED`, so a handler that throws fails the
   * request without undoing the confirmation: the user stays confirmed, exactly
   * as on real Cognito. `AdminCreateUser` never reaches here, as it never
   * reaches it on real Cognito.
   *
   * The occasion is what tells a sign-up being confirmed from a password being
   * reset, which real Cognito reports as two sources of the one trigger.
   */
  async postConfirmation(
    occasion: SimCognitoTriggerOccasion,
    context: SimCognitoTriggerContext,
  ): Promise<void> {
    await this.invocation.run(occasion, context);
  }

  /**
   * Run the `CustomMessage` trigger, if the pool has one, and read what it
   * wrote.
   *
   * This runs before the message is recorded, so a handler that throws leaves
   * the pool with no message rather than with the wording it was about to use.
   * A pool without the trigger, and a handler that wrote nothing, both read as
   * having left the pool's own wording alone.
   */
  async customMessage(
    occasion: SimCognitoTriggerOccasion,
    context: SimCognitoTriggerContext,
  ): Promise<SimCognitoCustomMessage> {
    return new SimCognitoCustomMessage(
      await this.invocation.run(occasion, context),
    );
  }

  /**
   * Run the `PreAuthentication` trigger, if the pool has one.
   *
   * A handler that throws refuses the sign-in, which is what the trigger is
   * for: the message it threw is carried into the
   * `UserLambdaValidationException` the caller sees.
   */
  async preAuthentication(context: SimCognitoTriggerContext): Promise<void> {
    await this.invocation.run(
      SimCognitoTriggerOccasion.preAuthentication,
      context,
    );
  }

  /**
   * Run the `PostAuthentication` trigger, if the pool has one.
   *
   * This runs once the tokens have been issued, so a handler that throws fails
   * the request without undoing the sign-in: the user is signed in, and the
   * tokens the pool issued stay issued, exactly as on real Cognito.
   */
  async postAuthentication(context: SimCognitoTriggerContext): Promise<void> {
    await this.invocation.run(
      SimCognitoTriggerOccasion.postAuthentication,
      context,
    );
  }

  /**
   * Run the `PreTokenGeneration` trigger, if the pool has one, and answer with
   * what its handler asked to change about the claims.
   *
   * A pool without the trigger, and a handler that returned the event without
   * writing a response, both answer with an override that changes nothing, so
   * the token layer applies one either way.
   */
  async preTokenGeneration(
    occasion: SimCognitoTriggerOccasion,
    context: SimCognitoTriggerContext & {
      readonly client: SimCognitoUserPoolClient;
    },
  ): Promise<SimCognitoClaimsOverride> {
    // Read before the function runs. The pool can be updated while it does,
    // and the answer is in the shape of the event that was sent.
    const version = context.pool.settings.lambdaConfig.tokenTriggerVersion;

    return this.claimsOverrides.read({
      returned: await this.invocation.run(occasion, context),
      version,
      clientId: context.client.id,
    });
  }

  /**
   * Run the `PreTokenGeneration` trigger for the access token an application is
   * getting for itself.
   *
   * Only a `V3_0` function is invoked for one, as on real Cognito.
   */
  async machineTokenGeneration(
    request: SimCognitoMachineTokenRequest,
  ): Promise<SimCognitoClaimsOverride> {
    const { pool, client } = request;
    const version = pool.settings.lambdaConfig.tokenTriggerVersion;

    if (version !== "V3_0") {
      return new SimCognitoClaimsOverride();
    }

    return this.claimsOverrides.read({
      returned: await this.invocation.send(
        SimCognitoTriggerOccasion.clientCredentialsTokenGeneration,
        pool,
        () => simCognitoMachineTokenEvent(request),
      ),
      version,
      clientId: client.id,
    });
  }
}
