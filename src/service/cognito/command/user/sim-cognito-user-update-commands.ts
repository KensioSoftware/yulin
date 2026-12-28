import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimCognitoPasswordCheck } from "../../user-pool/sim-cognito-password-check.js";
import type { SimCognitoAttributeUpdate } from "./sim-cognito-attribute-update.js";
import type { SimCognitoRequestResolver } from "../sim-cognito-request-resolver.js";
import type {
  SimAdminDeleteUserAttributesCommand,
  SimAdminDeleteUserAttributesCommandOutput,
  SimAdminDisableUserCommand,
  SimAdminDisableUserCommandOutput,
  SimAdminEnableUserCommand,
  SimAdminEnableUserCommandOutput,
  SimAdminSetUserPasswordCommand,
  SimAdminSetUserPasswordCommandOutput,
  SimAdminUpdateUserAttributesCommand,
  SimAdminUpdateUserAttributesCommandOutput,
} from "./user.command.js";

interface SimCognitoUserUpdateCommandsProperties {
  readonly resolver: SimCognitoRequestResolver;
  readonly attributeUpdate: SimCognitoAttributeUpdate;
}

interface SimCognitoCommandOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The commands that change a simulated user after it exists.
 *
 * These are the operations a test reaches for once a user has been created:
 * giving it a usable password, changing its attributes, and turning it off and
 * on again.
 */
export class SimCognitoUserUpdateCommands {
  private readonly resolver: SimCognitoRequestResolver;
  private readonly attributeUpdate: SimCognitoAttributeUpdate;

  constructor(properties: SimCognitoUserUpdateCommandsProperties) {
    this.resolver = properties.resolver;
    this.attributeUpdate = properties.attributeUpdate;
  }

  /**
   * Set a user's password.
   *
   * A permanent password confirms the user, which is what lets it sign in
   * normally. Without `Permanent: true` the password is temporary and the user
   * is left in `FORCE_CHANGE_PASSWORD`, exactly where `AdminCreateUser` left
   * it.
   */
  setPassword(
    command: SimAdminSetUserPasswordCommand,
    options?: SimCognitoCommandOptions,
  ): SimAdminSetUserPasswordCommandOutput {
    const { input } = command;
    const { pool, user } = this.resolver.poolUser(
      "cognito-idp:AdminSetUserPassword",
      input,
      options,
    );

    const password = new SimCognitoPasswordCheck(
      pool.settings.passwordPolicy,
    ).require("Password", input.Password);

    user.setPassword(password, input.Permanent);

    return { $metadata: {} };
  }

  /**
   * Change a user's attributes.
   *
   * The request names only the attributes it changes. The rest keep their
   * values, as they do on real Cognito. A pool that verifies the email address
   * or phone number sends a code to a new one, unless the request declares it
   * verified.
   */
  async updateAttributes(
    command: SimAdminUpdateUserAttributesCommand,
    options?: SimCognitoCommandOptions,
  ): Promise<SimAdminUpdateUserAttributesCommandOutput> {
    const { input } = command;
    const { pool, user } = this.resolver.poolUser(
      "cognito-idp:AdminUpdateUserAttributes",
      input,
      options,
    );

    await this.attributeUpdate.apply(
      { pool, user, clientMetadata: input.ClientMetadata },
      input.UserAttributes ?? [],
    );

    return { $metadata: {} };
  }

  /**
   * Delete some of a user's attributes.
   */
  deleteAttributes(
    command: SimAdminDeleteUserAttributesCommand,
    options?: SimCognitoCommandOptions,
  ): SimAdminDeleteUserAttributesCommandOutput {
    const { input } = command;

    this.resolver
      .user("cognito-idp:AdminDeleteUserAttributes", input, options)
      .deleteAttributes(input.UserAttributeNames ?? []);

    return { $metadata: {} };
  }

  /**
   * Disable a user, which stops it authenticating.
   */
  disable(
    command: SimAdminDisableUserCommand,
    options?: SimCognitoCommandOptions,
  ): SimAdminDisableUserCommandOutput {
    const { pool, user } = this.resolver.poolUser(
      "cognito-idp:AdminDisableUser",
      command.input,
      options,
    );

    user.disable();
    pool.auth.signOut(user.username);

    return { $metadata: {} };
  }

  /**
   * Enable a user again.
   */
  enable(
    command: SimAdminEnableUserCommand,
    options?: SimCognitoCommandOptions,
  ): SimAdminEnableUserCommandOutput {
    this.resolver
      .user("cognito-idp:AdminEnableUser", command.input, options)
      .enable();

    return { $metadata: {} };
  }
}
