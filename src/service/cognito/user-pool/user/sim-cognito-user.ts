import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimCognitoFederatedIdentity } from "../idp/sim-cognito-federated-identity.js";
import { SimCognitoUserIdentities } from "../idp/sim-cognito-user-identities.js";
import { SimCognitoUserMfa } from "./mfa/sim-cognito-user-mfa.js";
import { SimCognitoUserConfirmation } from "./sim-cognito-user-confirmation.js";
import { SimCognitoUserAttributeVerification } from "./sim-cognito-user-attribute-verification.js";
import { SimCognitoUserPasswordReset } from "./sim-cognito-user-password-reset.js";
import { SimCognitoUserWebAuthn } from "./web-authn/sim-cognito-user-web-authn.js";
import type {
  SimCognitoAttributeType,
  SimCognitoUserAttributes,
} from "./sim-cognito-user-attributes.js";
import { SimCognitoUserPassword } from "./sim-cognito-user-password.js";
import { SimCognitoUserStatus } from "./sim-cognito-user-status.js";
import type { SimCognitoUsername } from "./sim-cognito-username.js";

interface SimCognitoUserProperties {
  readonly username: SimCognitoUsername;
  readonly sub: string;
  readonly attributes: SimCognitoUserAttributes;
  readonly password?: string | undefined;

  /**
   * Where the user starts. `AdminCreateUser` leaves one in
   * `FORCE_CHANGE_PASSWORD`, which is the default, and `SignUp` leaves one in
   * `UNCONFIRMED`.
   */
  readonly status?: SimCognitoUserStatus | undefined;

  /**
   * Where the user came from, for one the pool is creating because an external
   * provider signed it in.
   */
  readonly identity?: SimCognitoFederatedIdentity | undefined;
  readonly clock: SimClock;
}

/**
 * One simulated Cognito user.
 *
 * The user's `sub` is a UUID Cognito allocates, and is not the username. Code
 * that keys on the wrong one works only while the two happen to match, which
 * they never do on a real pool.
 *
 * Where a user starts depends on how it was made. `AdminCreateUser` leaves one
 * in `FORCE_CHANGE_PASSWORD`, which is the status that stops it signing in
 * with the temporary password it was given, and `SignUp` leaves one in
 * `UNCONFIRMED` holding the confirmation code its pool issued.
 */
export class SimCognitoUser {
  public readonly username: SimCognitoUsername;
  public readonly sub: string;
  public readonly creationDate: Date;

  /** The email address and phone number the user has still to verify. */
  public readonly verification: SimCognitoUserAttributeVerification;

  /**
   * The external identities this user signs in with. A request cannot set
   * them, so they live on the user rather than among its attributes.
   */
  public readonly identities: SimCognitoUserIdentities;

  /** The second factors this user has registered. */
  public readonly mfa: SimCognitoUserMfa;

  /**
   * The passkeys this user has registered. A passkey is a first factor rather
   * than a second one, so it sits beside `mfa` rather than among it.
   */
  public readonly webAuthn: SimCognitoUserWebAuthn;

  /**
   * The password reset this user can go through, which is what a forgotten
   * password is replaced by and what an administrator can force.
   */
  public readonly passwordReset: SimCognitoUserPasswordReset;

  private readonly clock: SimClock;
  private readonly userAttributes: SimCognitoUserAttributes;
  private readonly confirmation: SimCognitoUserConfirmation;
  private userStatus: SimCognitoUserStatus;
  private userPassword: SimCognitoUserPassword;
  private isEnabled = true;
  private modifiedDate: Date;

  constructor(properties: SimCognitoUserProperties) {
    this.username = properties.username;
    this.sub = properties.sub;
    this.userAttributes = properties.attributes;
    this.userStatus =
      properties.status ?? SimCognitoUserStatus.forceChangePassword;
    this.clock = properties.clock;
    this.creationDate = this.clock.now();
    this.userPassword = new SimCognitoUserPassword({
      value: properties.password,
      setAt: this.creationDate,
    });
    this.confirmation = new SimCognitoUserConfirmation({
      status: this.userStatus,
      clock: this.clock,
    });
    this.verification = new SimCognitoUserAttributeVerification({
      clock: this.clock,
    });
    this.modifiedDate = this.creationDate;
    // Everything a user holds separately tells it when it has changed, so the
    // user's last modified date moves on wherever the change was made.
    const changed = (): void => {
      this.touch();
    };

    this.mfa = new SimCognitoUserMfa({
      attributes: this.userAttributes.values,
      changed,
    });
    this.webAuthn = new SimCognitoUserWebAuthn({ changed });
    this.identities = new SimCognitoUserIdentities({
      primary: properties.identity,
      changed,
    });
    this.passwordReset = new SimCognitoUserPasswordReset({
      confirmation: this.confirmation,
      status: (): SimCognitoUserStatus => this.userStatus,
      moved: (status): void => {
        this.moveTo(status);
      },
      chosen: (password): void => {
        this.setPassword(password, true);
      },
      changed,
    });
  }

  /** When the user last changed. */
  get lastModifiedDate(): Date {
    return this.modifiedDate;
  }

  /** The password the user has, which can be compared with and not read. */
  get password(): SimCognitoUserPassword {
    return this.userPassword;
  }

  /** Whether the user's password was set more than some days ago. */
  hasPasswordOlderThan(days: number): boolean {
    return this.userPassword.isOlderThan(days, this.clock.now());
  }

  /** Where the user is in the status lifecycle. */
  get status(): SimCognitoUserStatus {
    return this.userStatus;
  }

  /**
   * Whether the user may authenticate at all.
   *
   * A disabled user keeps its password and its attributes, and neither real
   * Cognito nor this simulation signs it in. A refresh is refused too, so
   * disabling a user ends the sessions it has rather than only stopping new
   * ones.
   */
  get enabled(): boolean {
    return this.isEnabled;
  }

  /**
   * The user's attributes, with the `sub` Cognito allocated among them.
   *
   * Most code reads a user's identifier from here.
   */
  get attributes(): readonly SimCognitoAttributeType[] {
    return [
      { Name: "sub", Value: this.sub },
      ...this.identities.attributes(),
      ...this.userAttributes.entries,
    ];
  }

  /**
   * The user's attributes by name, without the `sub` Cognito allocated.
   * An id token's claims are built from this.
   */
  get attributeValues(): ReadonlyMap<string, string> {
    return this.userAttributes.values;
  }

  /**
   * The code this user has outstanding, if it has one.
   *
   * Real Cognito sends the code to the user and never reports it back. A test
   * reads it from the pool. A code settles one sign-up or one password reset,
   * and settling it spends it.
   */
  get confirmationCode(): string | undefined {
    return this.confirmation.code;
  }

  /**
   * Set the password an admin gave this user.
   *
   * A permanent password is the user's own, and confirms it. A temporary one
   * leaves the user in `FORCE_CHANGE_PASSWORD`, having to replace it through
   * the `NEW_PASSWORD_REQUIRED` challenge before it can sign in normally.
   */
  setPassword(password: string, permanent: boolean | undefined): void {
    this.userPassword = new SimCognitoUserPassword({
      value: password,
      setAt: this.clock.now(),
    });
    this.moveTo(SimCognitoUserStatus.afterPasswordSet(permanent));
  }

  /**
   * Issue a fresh confirmation code, forgetting the one this user had.
   *
   * As on real Cognito, a code read before the resend confirms nothing.
   */
  resendConfirmationCode(): void {
    this.userStatus.requireResendable();
    this.confirmation.issueForSignUp();
    this.touch();
  }

  /**
   * Confirm the sign-up this user made, given the code it was issued.
   * A wrong code leaves the user where it was.
   */
  confirmSignUp(code: string | undefined): void {
    this.userStatus.requireConfirmable();
    this.confirmation.require(code);
    this.moveTo(SimCognitoUserStatus.confirmed);
  }

  /** Confirm the sign-up without a code, as `AdminConfirmSignUp` does. */
  confirm(): void {
    this.userStatus.requireConfirmable();
    this.moveTo(SimCognitoUserStatus.confirmed);
  }

  /**
   * Mark the named attributes verified, where this user has them.
   */
  verifyAttributes(names: readonly string[]): void {
    this.userAttributes.verify(names);
    this.touch();
  }

  /** Refuse attributes this user could not be given, before writing any. */
  requireWritable(requested: readonly SimCognitoAttributeType[]): void {
    this.userAttributes.requireWritable(requested);
  }

  /** Delete the named attributes from this user. */
  deleteAttributes(names: readonly string[]): void {
    this.userAttributes.delete(names);

    for (const name of names) {
      this.verification.forget(name);
    }

    this.touch();
  }

  /** Apply an attribute update to this user. */
  updateAttributes(
    requested: readonly SimCognitoAttributeType[] | undefined,
  ): void {
    this.userAttributes.update(requested);
    this.touch();
  }

  /** Let the user authenticate again. */
  enable(): void {
    this.isEnabled = true;
    this.touch();
  }

  /** Stop the user authenticating. */
  disable(): void {
    this.isEnabled = false;
    this.touch();
  }

  /**
   * Move the user to a status, and let the code it holds follow.
   *
   * A code settles one thing and no more, so it goes as soon as the user
   * leaves the status that issued it.
   */
  private moveTo(status: SimCognitoUserStatus): void {
    this.userStatus = status;
    this.confirmation.settle(status);
    this.touch();
  }

  private touch(): void {
    this.modifiedDate = this.clock.now();
  }
}
