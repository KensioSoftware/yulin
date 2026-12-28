import type { SimClock } from "../../../../util/clock/sim-clock.js";
import {
  requireSimCognitoCode,
  SimCognitoConfirmationCode,
  simCognitoVerificationCodeValidity,
} from "./sim-cognito-confirmation-code.js";

interface SimCognitoUserAttributeVerificationProperties {
  readonly clock: SimClock;
}

/**
 * The email address and phone number one user has still to verify.
 *
 * Each attribute has a code of its own, because a user can change both in one
 * request and answers for them one at a time. A sign-up or password reset code
 * is a different thing and lives in `SimCognitoUserConfirmation`.
 *
 * A pool that keeps the original value until the new one is verified holds the
 * new value here in the meantime.
 */
export class SimCognitoUserAttributeVerification {
  private readonly clock: SimClock;
  private readonly codes = new Map<string, SimCognitoConfirmationCode>();
  private readonly pending = new Map<string, string>();

  constructor(properties: SimCognitoUserAttributeVerificationProperties) {
    this.clock = properties.clock;
  }

  /**
   * The code an attribute is waiting for, if it is waiting for one.
   */
  code(attributeName: string): string | undefined {
    return this.codes.get(attributeName)?.value;
  }

  /**
   * The value an attribute takes once it is verified, where the pool kept the
   * original in place.
   */
  pendingValue(attributeName: string): string | undefined {
    return this.pending.get(attributeName);
  }

  /**
   * Hold a new value back until the user verifies it.
   */
  hold(attributeName: string, value: string): void {
    this.pending.set(attributeName, value);
  }

  /**
   * Issue a code for an attribute, replacing the one it had.
   */
  issue(attributeName: string): string {
    const code = SimCognitoConfirmationCode.issue(
      this.clock.now(),
      simCognitoVerificationCodeValidity,
    );

    this.codes.set(attributeName, code);

    return code.value;
  }

  /**
   * Refuse a candidate that is not the attribute's code.
   */
  require(attributeName: string, candidate: string | undefined): void {
    requireSimCognitoCode(
      this.codes.get(attributeName),
      candidate,
      this.clock.now(),
    );
  }

  /**
   * Forget the code and the held value of an attribute, because it has been
   * verified, replaced or deleted.
   */
  forget(attributeName: string): void {
    this.codes.delete(attributeName);
    this.pending.delete(attributeName);
  }
}
