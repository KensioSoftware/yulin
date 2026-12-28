import { randomInt } from "node:crypto";
import {
  SimCognitoCodeMismatchException,
  SimCognitoExpiredCodeException,
} from "../../error/sim-cognito.error.js";

/**
 * How many digits a Cognito confirmation code has.
 */
const codeDigits = 6;

const hourInMs = 60 * 60 * 1000;

/**
 * How long a code answers for, in milliseconds.
 *
 * Real Cognito gives a sign-up or attribute verification code 24 hours and an
 * account recovery code one hour.
 */
export const simCognitoVerificationCodeValidity = 24 * hourInMs;
export const simCognitoRecoveryCodeValidity = hourInMs;

interface SimCognitoConfirmationCodeProperties {
  readonly value: string;
  readonly expiresAt: Date;
}

/**
 * A code a pool issues for a user to answer with.
 *
 * Real Cognito emails or texts the code and never reports it back. This class
 * exposes the value, and a pool hands it to a test through
 * `SimCognitoUserPool.confirmationCode` and `attributeVerificationCode`. That
 * is the one place this simulation knowingly tells a caller something real
 * Cognito would not.
 *
 * The code is six digits, as a real one is, so code parsing or validating it
 * gets the shape it would get in a deployment.
 */
export class SimCognitoConfirmationCode {
  public readonly value: string;
  private readonly expiresAt: Date;

  private constructor(properties: SimCognitoConfirmationCodeProperties) {
    this.value = properties.value;
    this.expiresAt = properties.expiresAt;
  }

  /**
   * Issue a fresh code that answers for a while.
   *
   * Leading zeros are kept, because a real code has them and a test treating
   * the value as a number would lose them.
   */
  static issue(now: Date, validity: number): SimCognitoConfirmationCode {
    return new SimCognitoConfirmationCode({
      value: String(randomInt(0, 10 ** codeDigits)).padStart(codeDigits, "0"),
      expiresAt: new Date(now.getTime() + validity),
    });
  }

  /**
   * Whether a candidate is this code.
   */
  matches(candidate: string | undefined): boolean {
    return candidate === this.value;
  }

  /**
   * Whether the code has stopped answering by a given moment.
   */
  isExpiredAt(now: Date): boolean {
    return now >= this.expiresAt;
  }
}

/**
 * Refuse a candidate that is not the code issued, or that arrives too late.
 *
 * A user holding no code at all is refused as having an expired one. Real
 * Cognito answers a code that has already been spent the same way.
 */
export function requireSimCognitoCode(
  issued: SimCognitoConfirmationCode | undefined,
  candidate: string | undefined,
  now: Date,
): void {
  if (issued?.isExpiredAt(now) !== false) {
    throw new SimCognitoExpiredCodeException(
      "Invalid code provided, please request a code again.",
    );
  }

  if (!issued.matches(candidate)) {
    throw new SimCognitoCodeMismatchException(
      "Invalid verification code provided, please try again.",
    );
  }
}
