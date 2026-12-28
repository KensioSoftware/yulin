import {
  SimCognitoNotAuthorizedException,
  SimCognitoPasswordResetRequiredException,
  SimCognitoUserNotConfirmedException,
  SimCognitoUserNotFoundException,
} from "../../error/sim-cognito.error.js";
import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import { requireSimCognitoUsername } from "../user/sim-cognito-username.js";

/**
 * Resolve the user a sign-in names, as the app client reports one that is not
 * there.
 *
 * A client with `PreventUserExistenceErrors` of `ENABLED` answers with the
 * same refusal a wrong password gets, and one left on the `LEGACY` default
 * says the user does not exist.
 */
export function requireSimCognitoSignInUser(
  pool: SimCognitoUserPool,
  client: SimCognitoUserPoolClient,
  username: string,
): SimCognitoUser {
  const user = pool.findUser(requireSimCognitoUsername(username));

  // The Cognito API reference takes a sub where an operation has a Username
  // input, and says nothing about one in the parameters of a sign-in.
  if (user?.sub === username && user.username !== username) {
    return refuseUnknownUser(client, username);
  }

  if (user === undefined) {
    return refuseUnknownUser(client, username);
  }

  return user;
}

function refuseUnknownUser(
  client: SimCognitoUserPoolClient,
  username: string,
): never {
  if (client.preventUserExistenceErrors.hidesUserExistence) {
    throw new SimCognitoNotAuthorizedException(
      "Incorrect username or password.",
    );
  }

  throw new SimCognitoUserNotFoundException(`User ${username} does not exist.`);
}

/**
 * Refuse a user that has been disabled.
 *
 * Disabling a user stops it authenticating at all, so it is checked by a token
 * refresh as well as by a sign-in: a user disabled after signing in cannot go
 * on renewing its session.
 */
export function requireSimCognitoEnabled(user: SimCognitoUser): void {
  if (!user.enabled) {
    throw new SimCognitoNotAuthorizedException("User is disabled.");
  }
}

/**
 * Refuse a sign-in by a user that has not confirmed its sign-up.
 *
 * This is checked after the password, because that is the order real Cognito
 * answers in: an unconfirmed user with the wrong password is refused as any
 * other wrong password is, and one with the right password is told what is
 * actually missing, so an application can send it to `ConfirmSignUp`.
 */
export function requireSimCognitoConfirmed(user: SimCognitoUser): void {
  if (user.status.isUnconfirmed) {
    throw new SimCognitoUserNotConfirmedException("User is not confirmed.");
  }
}

/**
 * Refuse a sign-in by a user whose password an administrator has reset.
 *
 * This is checked alongside the confirmation, and for the same reason: the
 * user is told what is actually missing, so an application can send it to
 * `ConfirmForgotPassword` with the code the reset issued rather than back to
 * the password field.
 */
export function requireSimCognitoPasswordSet(user: SimCognitoUser): void {
  if (user.status.mustResetPassword) {
    throw new SimCognitoPasswordResetRequiredException(
      "Password reset required for the user.",
    );
  }
}

/**
 * Refuse a sign-in the user cannot make.
 *
 * A disabled user and a wrong password both fail as `NotAuthorizedException`,
 * saying no more than real Cognito says. A user created without a
 * `TemporaryPassword` has no password at all, so nothing matches: real Cognito
 * generates one and sends it to the user, and nothing here delivers a message
 * for the user to read it from.
 *
 * A temporary password stops working once the pool's
 * `TemporaryPasswordValidityDays` have passed. The right password is what
 * reports that, so a wrong one still says no more than it did.
 */
export function requireSimCognitoSignIn(
  pool: SimCognitoUserPool,
  user: SimCognitoUser,
  password: string,
): void {
  requireSimCognitoEnabled(user);

  if (!user.password.matches(password)) {
    throw new SimCognitoNotAuthorizedException(
      "Incorrect username or password.",
    );
  }

  requireSimCognitoPasswordInDate(pool, user);
}

/**
 * Refuse a temporary password the pool's policy has let expire.
 */
export function requireSimCognitoPasswordInDate(
  pool: SimCognitoUserPool,
  user: SimCognitoUser,
): void {
  if (
    user.status.mustChangePassword &&
    user.hasPasswordOlderThan(
      pool.settings.passwordPolicy.temporaryPasswordValidityDays,
    )
  ) {
    throw new SimCognitoNotAuthorizedException(
      "Temporary password has expired and must be reset by an administrator.",
    );
  }
}

/**
 * Refuse a user that cannot start a sign-in at all, whatever it is signing in
 * with.
 *
 * A disabled user, one that has not confirmed its sign-up and one whose
 * password an administrator has reset are each refused the way they are for a
 * password sign-in. A factor that is not a password reaches these three on its
 * own, because there is no password check to reach them from.
 */
export function requireSimCognitoReadyToSignIn(user: SimCognitoUser): void {
  requireSimCognitoEnabled(user);
  requireSimCognitoConfirmed(user);
  requireSimCognitoPasswordSet(user);
}
