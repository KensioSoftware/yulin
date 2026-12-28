import { simCognitoUserPoolRegionName } from "../sim-cognito-user-pool-id.js";
import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoTriggerContext } from "./sim-cognito-trigger-context.js";
import type { SimCognitoTriggerName } from "./sim-cognito-trigger-name.js";
import type { SimCognitoTriggerOccasion } from "./sim-cognito-trigger-occasion.js";
import { SimCognitoTriggerRequest } from "./sim-cognito-trigger-request.js";

/**
 * The SDK version real Cognito reports for a caller it could not identify,
 * which is what an SDK v3 client gets.
 *
 * Every invocation here reports this, because nothing in a simulated request
 * says which SDK made it. A handler branching on it would branch the same way
 * against a real pool called from the JavaScript SDK, and differently from one
 * called by an older SDK that does announce itself.
 */
const awsSdkVersion = "aws-sdk-unknown-unknown";

/**
 * The client id real Cognito reports for an operation no app client made.
 *
 * `AdminCreateUser` and `AdminConfirmSignUp` are called with AWS credentials
 * rather than through an app client, so there is no client id to report.
 */
const adminCallerClientId = "CLIENT_ID_NOT_APPLICABLE";

/**
 * The `version` of the event a pool's token trigger is sent, which is the
 * number in the configured `LambdaVersion`.
 */
export function simCognitoTokenEventVersion(pool: SimCognitoUserPool): string {
  return pool.settings.lambdaConfig.tokenTriggerVersion.slice(1, 2);
}

/**
 * What every trigger event says about where it came from.
 */
export function simCognitoTriggerOrigin(
  pool: SimCognitoUserPool,
  client: SimCognitoUserPoolClient | undefined,
): object {
  return {
    region: simCognitoUserPoolRegionName(pool.id),
    userPoolId: pool.id,
    callerContext: {
      awsSdkVersion,
      clientId: client?.id ?? adminCallerClientId,
    },
  };
}

/**
 * The event document a simulated Cognito Lambda trigger is invoked with.
 *
 * The shape is the real one, down to the `response` a handler is expected to
 * hand back with its answer written into it. Only `PreSignUp` is asked
 * anything, so it is the only one whose response arrives with fields already
 * in it, which is how real Cognito sends it.
 */
export class SimCognitoTriggerEvent {
  private readonly context: SimCognitoTriggerContext;

  constructor(context: SimCognitoTriggerContext) {
    this.context = context;
  }

  /**
   * The event for one occasion.
   */
  document(occasion: SimCognitoTriggerOccasion): object {
    return {
      version: this.version(occasion.trigger),
      ...simCognitoTriggerOrigin(this.context.pool, this.context.client),
      userName: this.context.user.username,
      triggerSource: occasion.source,
      request: new SimCognitoTriggerRequest(this.context).document(occasion),
      response: this.response(occasion.trigger),
    };
  }

  /**
   * The response half of the event, as real Cognito sends it.
   *
   * A `PreSignUp` handler is sent the three flags it can answer with, already
   * set to false, so a handler reading one before writing it finds what it
   * would find against a real pool. A `V2_0` or `V3_0` token trigger is sent the
   * one field it can write, set to null.
   */
  private response(trigger: SimCognitoTriggerName): object {
    if (trigger === "PreTokenGeneration" && this.version(trigger) !== "1") {
      return { claimsAndScopeOverrideDetails: null };
    }

    if (trigger !== "PreSignUp") {
      return {};
    }

    return {
      autoConfirmUser: false,
      autoVerifyEmail: false,
      autoVerifyPhone: false,
    };
  }

  /**
   * The event version, which only the token trigger has more than one of.
   */
  private version(trigger: SimCognitoTriggerName): string {
    return trigger === "PreTokenGeneration"
      ? simCognitoTokenEventVersion(this.context.pool)
      : "1";
  }
}
