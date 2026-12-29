import {
  simCognitoCodeParameter,
  simCognitoUsernameParameter,
} from "../message/sim-cognito-message-placeholders.js";
import { SimCognitoGroupConfiguration } from "../token/sim-cognito-group-configuration.js";
import { simCognitoCustomAuthRequest } from "./sim-cognito-custom-auth-request.js";
import type { SimCognitoTriggerContext } from "./sim-cognito-trigger-context.js";
import { SimCognitoTriggerOccasion } from "./sim-cognito-trigger-occasion.js";

/**
 * The `request` half of the event one trigger is given.
 *
 * Each trigger reads its own set of fields, and two of them name the same data
 * differently, which is not a detail to smooth over: a `PreAuthentication`
 * handler reads `request.validationData` where a `PostAuthentication` one reads
 * `request.clientMetadata`, and both come from the `ClientMetadata` the sign-in
 * carried.
 */
export class SimCognitoTriggerRequest {
  private readonly context: SimCognitoTriggerContext;

  constructor(context: SimCognitoTriggerContext) {
    this.context = context;
  }

  /**
   * The request for one occasion.
   *
   * Only `CustomMessage` reads the occasion rather than the trigger: it covers
   * three of them, and the invitation is the one that names the user.
   */
  document(occasion: SimCognitoTriggerOccasion): object {
    switch (occasion.trigger) {
      case "PreSignUp": {
        return this.preSignUp();
      }
      case "PostConfirmation": {
        return this.postConfirmation();
      }
      case "PreAuthentication": {
        return this.preAuthentication();
      }
      case "PostAuthentication": {
        return this.postAuthentication();
      }
      case "PreTokenGeneration": {
        return this.preTokenGeneration();
      }
      case "CustomMessage": {
        return this.customMessage(occasion);
      }
      case "DefineAuthChallenge":
      case "CreateAuthChallenge":
      case "VerifyAuthChallengeResponse": {
        return this.customAuth(occasion);
      }
    }
  }

  /**
   * What a `PreTokenGeneration` handler is given.
   *
   * `groupConfiguration.groupsToOverride` is the user's groups in precedence
   * order, with the roles those groups give beside it. A handler copies the
   * whole of it back into `groupOverrideDetails` to leave the claims alone.
   *
   * The scopes are there for a `V2_0` or `V3_0` function, which can change them.
   *
   * The client metadata is there only where the occasion carried it, which is a
   * challenge response and nothing else: real Cognito does not pass an
   * `InitiateAuth` request's `ClientMetadata` on to this trigger.
   */
  private preTokenGeneration(): object {
    const { pool, user, scopes = [] } = this.context;
    const { tokenTriggerVersion } = pool.settings.lambdaConfig;

    return {
      userAttributes: this.userAttributes(),
      groupConfiguration: SimCognitoGroupConfiguration.of(
        pool.groupsOf(user.username),
      ).toEvent(),
      ...(tokenTriggerVersion !== "V1_0" && { scopes: [...scopes] }),
      ...this.clientMetadata(),
    };
  }

  /**
   * What a `PreSignUp` handler is given.
   *
   * The attributes carry no `sub`, because the user does not exist yet: real
   * Cognito allocates one only once the sign-up has got past this handler. A
   * handler keying an external record on `sub` has to do it in
   * `PostConfirmation` instead, here as there.
   */
  private preSignUp(): object {
    return {
      userAttributes: Object.fromEntries(this.context.user.attributeValues),
      ...this.validationData(),
      ...this.clientMetadata(),
    };
  }

  /**
   * What a `PostConfirmation` handler is given, which is the confirmed user's
   * attributes with the `sub` Cognito allocated among them.
   */
  private postConfirmation(): object {
    return { userAttributes: this.userAttributes(), ...this.clientMetadata() };
  }

  /**
   * What a `CustomMessage` handler is given.
   *
   * `codeParameter` is the placeholder rather than the code, as it is on real
   * Cognito: a handler writes it into the message it returns and the code goes
   * in afterwards. `usernameParameter` is there for the invitation an
   * administrator's user is sent, which is the message that names the user.
   *
   * There is no `linkParameter`. Real Cognito passes one for a pool verifying
   * by link, and `CONFIRM_WITH_LINK` is refused here, so a handler given one
   * would be writing a link into a message no simulation ever follows.
   */
  private customMessage(occasion: SimCognitoTriggerOccasion): object {
    return {
      userAttributes: this.userAttributes(),
      codeParameter: simCognitoCodeParameter,
      ...(occasion ===
        SimCognitoTriggerOccasion.customMessageAdminCreateUser && {
        usernameParameter: simCognitoUsernameParameter,
      }),
      ...this.clientMetadata(),
    };
  }

  /**
   * What the three custom authentication handlers are given.
   *
   * `userNotFound` is there for an app client that hides user existence, and
   * is always false. A sign-in naming a user the pool does not hold is refused
   * before any trigger runs here.
   */
  private customAuth(occasion: SimCognitoTriggerOccasion): object {
    const { client, customAuth } = this.context;

    return {
      userAttributes: this.userAttributes(),
      ...simCognitoCustomAuthRequest(occasion.trigger, customAuth),
      ...this.clientMetadata(),
      ...(client?.preventUserExistenceErrors.hidesUserExistence === true && {
        userNotFound: false,
      }),
    };
  }

  private preAuthentication(): object {
    return {
      userAttributes: this.userAttributes(),
      ...(this.context.clientMetadata !== undefined && {
        validationData: { ...this.context.clientMetadata },
      }),
      // A sign-in naming a user the pool does not hold is refused before any
      // trigger runs here, so the trigger only ever sees a user that exists.
      // Real Cognito fires it with `userNotFound: true` for an app client
      // that hides user existence, which this simulation does not do.
      userNotFound: false,
    };
  }

  private postAuthentication(): object {
    return {
      userAttributes: this.userAttributes(),
      // Devices are not remembered here: `CreateUserPool` refuses a
      // `DeviceConfiguration`, so no sign-in is ever made from a new device.
      newDeviceUsed: false,
      ...this.clientMetadata(),
    };
  }

  /**
   * The user's attributes by name, as a trigger event carries them.
   *
   * The event is a plain object of strings rather than the `Name`/`Value` pairs
   * the API answers with, and `sub` is among them.
   */
  private userAttributes(): Record<string, string> {
    return {
      sub: this.context.user.sub,
      ...Object.fromEntries(this.context.user.attributeValues),
    };
  }

  private clientMetadata(): object {
    if (this.context.clientMetadata === undefined) {
      return {};
    }

    return { clientMetadata: { ...this.context.clientMetadata } };
  }

  private validationData(): object {
    if (this.context.validationData === undefined) {
      return {};
    }

    return { validationData: { ...this.context.validationData } };
  }
}
