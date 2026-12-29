import { SimCognitoInvalidLambdaResponseException } from "../../error/sim-cognito-trigger.error.js";
import type { SimCognitoCreatedChallenge } from "../auth/sim-cognito-custom-auth-progress.js";

/**
 * What a `DefineAuthChallenge` handler decided the sign-in does next.
 */
export interface SimCognitoDefinedChallenge {
  readonly issueTokens: boolean;
  readonly failAuthentication: boolean;
  readonly challengeName: string | undefined;
}

/**
 * The response half of the event a custom authentication handler returned.
 *
 * Its values are `unknown` because a handler writes whatever it likes there.
 */
function answerOf(returned: unknown): Readonly<Record<string, unknown>> {
  const { response } = returned as { response?: unknown };

  return { ...(response as object | undefined) };
}

/**
 * Read what a `DefineAuthChallenge` handler returned.
 */
export function readSimCognitoDefinedChallenge(
  returned: unknown,
): SimCognitoDefinedChallenge {
  const answer = answerOf(returned);
  const challengeName = answer["challengeName"];

  return {
    issueTokens: answer["issueTokens"] === true,
    failAuthentication: answer["failAuthentication"] === true,
    challengeName:
      typeof challengeName === "string" ? challengeName : undefined,
  };
}

/**
 * Read what a `CreateAuthChallenge` handler returned.
 */
export function readSimCognitoCreatedChallenge(
  returned: unknown,
): SimCognitoCreatedChallenge {
  const answer = answerOf(returned);
  const metadata = answer["challengeMetadata"];

  return {
    publicParameters: parameters(
      "publicChallengeParameters",
      answer["publicChallengeParameters"],
    ),
    privateParameters: parameters(
      "privateChallengeParameters",
      answer["privateChallengeParameters"],
    ),
    metadata: typeof metadata === "string" ? metadata : undefined,
  };
}

/**
 * Whether a `VerifyAuthChallengeResponse` handler accepted the answer.
 *
 * Anything but `true` reads as a wrong answer.
 */
export function readSimCognitoAnswerCorrect(returned: unknown): boolean {
  return answerOf(returned)["answerCorrect"] === true;
}

/**
 * One of the two maps of strings a `CreateAuthChallenge` handler writes.
 *
 * A string, a list or a value of another type is refused, because AWS
 * documents both maps as strings and a number read back here would reach the
 * application as one. A handler that writes neither map is taken at its word.
 */
function parameters(
  field: string,
  value: unknown,
): Readonly<Record<string, string>> {
  const written = value ?? {};
  const entries = Object.entries(written);

  if (
    typeof written !== "object" ||
    Array.isArray(written) ||
    !entries.every(isTextEntry)
  ) {
    throw new SimCognitoInvalidLambdaResponseException(
      `The CreateAuthChallenge trigger returned a ${field} that is ` +
        `not a map of strings`,
    );
  }

  return Object.fromEntries(entries);
}

function isTextEntry(entry: [string, unknown]): entry is [string, string] {
  return typeof entry[1] === "string";
}
