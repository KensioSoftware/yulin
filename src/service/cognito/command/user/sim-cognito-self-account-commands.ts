import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";
import {
  requireSimCognitoEnabled,
  requireSimCognitoPasswordInDate,
  requireSimCognitoPasswordSet,
} from "../../user-pool/auth/sim-cognito-sign-in.js";
import { SimCognitoPasswordCheck } from "../../user-pool/sim-cognito-password-check.js";
import type {
  SimChangePasswordCommand,
  SimChangePasswordCommandOutput,
  SimDeleteUserCommand,
  SimDeleteUserCommandOutput,
} from "./self-service.command.js";
import type { SimCognitoTokenUser } from "./sim-cognito-token-user.js";

interface SimCognitoSelfAccountCommandsProperties {
  readonly tokenUser: SimCognitoTokenUser;
}

/**
 * The commands a signed-in user changes its password and closes its account
 * with.
 */
export class SimCognitoSelfAccountCommands {
  private readonly tokenUser: SimCognitoTokenUser;

  constructor(properties: SimCognitoSelfAccountCommandsProperties) {
    this.tokenUser = properties.tokenUser;
  }

  /**
   * Replace the signed-in user's password.
   *
   * The user has to give the password it has, unless it has none and signs in
   * with a passkey alone. Its tokens go on working.
   */
  changePassword(
    command: SimChangePasswordCommand,
  ): SimChangePasswordCommandOutput {
    const { input } = command;
    const { pool, user } = this.tokenUser.require(
      input.AccessToken,
      "ChangePassword",
    );

    requireSimCognitoEnabled(user);
    requireSimCognitoPasswordSet(user);
    user.status.requireResettable();

    if (user.password.isSet) {
      if (input.PreviousPassword === undefined) {
        throw new SimCognitoInvalidParameterException(
          "ChangePassword needs a PreviousPassword for a user that has a " +
            "password",
        );
      }

      if (!user.password.matches(input.PreviousPassword)) {
        throw new SimCognitoNotAuthorizedException(
          "Incorrect username or password.",
        );
      }

      requireSimCognitoPasswordInDate(pool, user);
    }

    const password = new SimCognitoPasswordCheck(
      pool.settings.passwordPolicy,
    ).require("ProposedPassword", input.ProposedPassword);

    user.setPassword(password, true);

    return { $metadata: {} };
  }

  /**
   * Delete the signed-in user, and every token it holds.
   */
  deleteUser(command: SimDeleteUserCommand): SimDeleteUserCommandOutput {
    const { pool, user } = this.tokenUser.require(
      command.input.AccessToken,
      "DeleteUser",
    );

    pool.removeUser(user);

    return { $metadata: {} };
  }
}
