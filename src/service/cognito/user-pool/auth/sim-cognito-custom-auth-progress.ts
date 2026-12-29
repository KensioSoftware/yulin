/**
 * The challenge a custom authentication flow asks its user.
 */
export const simCognitoCustomChallenge = "CUSTOM_CHALLENGE";

/**
 * One answered challenge, as the `session` array of a custom authentication
 * trigger's event carries it.
 */
export interface SimCognitoChallengeResult {
  readonly challengeName: string;
  readonly challengeResult: boolean;

  /** The name `CreateAuthChallenge` gave the challenge, where it gave one. */
  readonly challengeMetadata?: string | undefined;
}

/**
 * What a `CreateAuthChallenge` handler made for one challenge.
 */
export interface SimCognitoCreatedChallenge {
  /** What the application is given to put the question to the user. */
  readonly publicParameters: Readonly<Record<string, string>>;

  /** What `VerifyAuthChallengeResponse` checks the answer against. */
  readonly privateParameters: Readonly<Record<string, string>>;
  readonly metadata: string | undefined;
}

/**
 * How far a custom sign-in has got: the challenges answered so far, and the
 * one waiting for an answer.
 *
 * It lives on the auth session. The private parameters are never sent to the
 * application, as real Cognito never sends them.
 */
export interface SimCognitoCustomAuthProgress {
  readonly results: readonly SimCognitoChallengeResult[];
  readonly challenge: SimCognitoCreatedChallenge;
}
