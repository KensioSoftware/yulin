interface SimCognitoUserPasswordProperties {
  /** The password, or nothing for a user that has none. */
  readonly value?: string | undefined;
  readonly setAt: Date;
}

const dayInMs = 24 * 60 * 60 * 1000;

/**
 * The password one simulated user can authenticate with, if it has one.
 *
 * The value is held rather than hashed, and nothing exposes it: a caller can
 * only ask whether a candidate matches. That is a modelling choice rather than
 * a security boundary, as it is for simulated KMS key material, since this all
 * runs in one process and anything sharing that process can reach the object.
 */
export class SimCognitoUserPassword {
  private readonly value: string | undefined;
  private readonly setAt: Date;

  constructor(properties: SimCognitoUserPasswordProperties) {
    this.value = properties.value;
    this.setAt = properties.setAt;
  }

  /**
   * Whether the user has a password at all.
   *
   * `AdminCreateUser` leaves one without when the request named no
   * `TemporaryPassword`. A federated user has its password at its provider.
   */
  get isSet(): boolean {
    return this.value !== undefined;
  }

  /**
   * Whether a candidate password is this one. A user with no password matches
   * nothing.
   */
  matches(candidate: string | undefined): boolean {
    return this.isSet && candidate === this.value;
  }

  /**
   * Whether this password was set more than a number of days ago, which is
   * what ends a temporary one.
   */
  isOlderThan(days: number, now: Date): boolean {
    return now.getTime() - this.setAt.getTime() >= days * dayInMs;
  }
}
