import {
  simCognitoCustomChallenge,
  type SimCognitoChallengeResult,
} from "../auth/sim-cognito-custom-auth-progress.js";
import type { SimCognitoTriggerName } from "./sim-cognito-trigger-name.js";

/**
 * What the three custom authentication triggers are told about a sign-in.
 */
export interface SimCognitoCustomAuthContext {
  /** The challenges answered so far, oldest first. */
  readonly results: readonly SimCognitoChallengeResult[];

  /** What `CreateAuthChallenge` put aside to check the answer against. */
  readonly privateParameters?: Readonly<Record<string, string>> | undefined;

  /** The answer the user gave. */
  readonly answer?: string | undefined;
}

/**
 * The fields of a custom authentication trigger's `request` beyond the user
 * attributes and client metadata every one of them has.
 *
 * `DefineAuthChallenge` reads the answered challenges, `CreateAuthChallenge`
 * reads those and the challenge it is to create, and
 * `VerifyAuthChallengeResponse` reads the answer and what to check it against.
 */
export function simCognitoCustomAuthRequest(
  trigger: SimCognitoTriggerName,
  context: SimCognitoCustomAuthContext | undefined,
): object {
  if (trigger === "VerifyAuthChallengeResponse") {
    return {
      privateChallengeParameters: { ...context?.privateParameters },
      challengeAnswer: context?.answer,
    };
  }

  // A handler gets copies, as it does on real Cognito. Writing to one leaves
  // the pool's own record alone.
  const session = (context?.results ?? []).map((result) => ({ ...result }));

  return trigger === "CreateAuthChallenge"
    ? { challengeName: simCognitoCustomChallenge, session }
    : { session };
}
