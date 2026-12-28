import type { SimCognitoTriggerName } from "./sim-cognito-trigger-name.js";

/**
 * The response fields each trigger is sent before its handler has answered.
 *
 * A `PreSignUp` handler is sent the three flags it can answer with, already set
 * to false. A custom authentication handler is sent its fields set to null. A
 * handler reading one before writing it finds what it would find against a
 * real pool. Every other trigger is sent an empty response.
 */
const blankResponses: ReadonlyMap<SimCognitoTriggerName, object> = new Map<
  SimCognitoTriggerName,
  object
>([
  [
    "PreSignUp",
    { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  ],
  [
    "DefineAuthChallenge",
    { challengeName: null, issueTokens: null, failAuthentication: null },
  ],
  [
    "CreateAuthChallenge",
    {
      publicChallengeParameters: null,
      privateChallengeParameters: null,
      challengeMetadata: null,
    },
  ],
  ["VerifyAuthChallengeResponse", { answerCorrect: null }],
]);

/**
 * The response half of a trigger's event, as real Cognito sends it.
 */
export function simCognitoBlankTriggerResponse(
  trigger: SimCognitoTriggerName,
): object {
  return { ...blankResponses.get(trigger) };
}
