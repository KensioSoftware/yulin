import { SimCognitoInvalidLambdaResponseException } from "../../error/sim-cognito-trigger.error.js";
import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";
import { simCognitoCustomChallenge } from "../../user-pool/auth/sim-cognito-custom-auth-progress.js";
import type { SimCognitoDefinedChallenge } from "../../user-pool/trigger/sim-cognito-custom-auth-answer.js";

/**
 * Refuse a sign-in the `DefineAuthChallenge` handler turned down.
 */
export function requireSimCognitoAuthentication(
  defined: SimCognitoDefinedChallenge,
): void {
  if (defined.failAuthentication) {
    throw new SimCognitoNotAuthorizedException(
      "Incorrect username or password.",
    );
  }
}

/**
 * Refuse a next challenge this simulation cannot put to the user.
 */
export function requireSimCognitoCustomChallenge(
  defined: SimCognitoDefinedChallenge,
): void {
  const { challengeName } = defined;

  if (challengeName === simCognitoCustomChallenge) {
    return;
  }

  if (challengeName === undefined) {
    throw new SimCognitoInvalidLambdaResponseException(
      "The DefineAuthChallenge trigger returned no next step: its response " +
        "needs a challengeName, or issueTokens or failAuthentication set " +
        "to true",
    );
  }

  throw new SimCognitoInvalidParameterException(
    `The DefineAuthChallenge trigger asked for ${challengeName}, which is ` +
      `not simulated in a custom authentication flow: ` +
      `${simCognitoCustomChallenge} is the challenge it can ask for here`,
  );
}
