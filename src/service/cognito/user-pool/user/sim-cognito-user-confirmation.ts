import type { SimClock } from "../../../../util/clock/sim-clock.js";
import {
  requireSimCognitoCode,
  SimCognitoConfirmationCode,
  simCognitoRecoveryCodeValidity,
  simCognitoVerificationCodeValidity,
} from "./sim-cognito-confirmation-code.js";
import type { SimCognitoUserStatus } from "./sim-cognito-user-status.js";

interface SimCognitoUserConfirmationProperties {
  readonly status: SimCognitoUserStatus;
  readonly clock: SimClock;
}

/**
 * The code one user has outstanding.
 *
 * A user that signed itself up holds one until it confirms, a user that asked
 * to reset a forgotten password holds one until it sets the new one, and a
 * user doing neither holds none. Keeping the code and what it answers together
 * is the same modelling choice `SimCognitoUserPassword` makes: the user asks
 * whether a candidate is right, rather than reading the value out to compare
 * it.
 *
 * The value is readable, unlike a password, so that a test can answer with a
 * code it was never sent.
 */
export class SimCognitoUserConfirmation {
  private readonly clock: SimClock;
  #code: SimCognitoConfirmationCode | undefined;

  constructor(properties: SimCognitoUserConfirmationProperties) {
    this.clock = properties.clock;
    this.settle(properties.status);
  }

  /**
   * The code outstanding, if there is one. An expired code is still reported.
   */
  get code(): string | undefined {
    return this.#code?.value;
  }

  /**
   * Issue a fresh sign-up code, forgetting any outstanding one.
   */
  issueForSignUp(): void {
    this.issue(simCognitoVerificationCodeValidity);
  }

  /**
   * Issue a fresh password reset code, forgetting any outstanding one.
   */
  issueForReset(): void {
    this.issue(simCognitoRecoveryCodeValidity);
  }

  /**
   * Follow the user to a status.
   *
   * A user waiting to be confirmed holds a code, and one that has left
   * `UNCONFIRMED` has spent it: a code confirms one sign-up and no more. A
   * user an administrator has sent to `RESET_REQUIRED` is issued its code
   * after the move, because the code is what the reset is answered with.
   */
  settle(status: SimCognitoUserStatus): void {
    this.#code = undefined;

    if (status.isUnconfirmed) {
      this.issueForSignUp();
    }

    if (status.mustResetPassword) {
      this.issueForReset();
    }
  }

  /**
   * Refuse a candidate that is not the code outstanding, or that arrives after
   * the code has expired.
   */
  require(candidate: string | undefined): void {
    requireSimCognitoCode(this.#code, candidate, this.clock.now());
  }

  private issue(validity: number): void {
    this.#code = SimCognitoConfirmationCode.issue(this.clock.now(), validity);
  }
}
