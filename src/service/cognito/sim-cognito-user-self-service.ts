import type * as simCognitoCommands from "./command/user/self-service.command.js";
import { SimCognitoUserFactors } from "./sim-cognito-user-factors.js";

/**
 * What a signed-in user does to its own account: changing and verifying its
 * attributes, changing its password and deleting itself.
 *
 * No caller is read by any of these. The access token in the request is the
 * whole of the authorization, as it is on real Cognito.
 */
export abstract class SimCognitoUserSelfService extends SimCognitoUserFactors {
  /**
   * Handle an UpdateUserAttributes Command from the SDK.
   */
  async updateUserAttributes(
    command: simCognitoCommands.SimUpdateUserAttributesCommand,
  ): Promise<simCognitoCommands.SimUpdateUserAttributesCommandOutput> {
    await this.background.sequence();
    return this.commands.selfAttributes.update(command);
  }

  /**
   * Handle a DeleteUserAttributes Command from the SDK.
   */
  async deleteUserAttributes(
    command: simCognitoCommands.SimDeleteUserAttributesCommand,
  ): Promise<simCognitoCommands.SimDeleteUserAttributesCommandOutput> {
    await this.background.sequence();
    return this.commands.selfAttributes.delete(command);
  }

  /**
   * Handle a GetUserAttributeVerificationCode Command from the SDK.
   */
  async getUserAttributeVerificationCode(
    command: simCognitoCommands.SimGetUserAttributeVerificationCodeCommand,
  ): Promise<simCognitoCommands.SimGetUserAttributeVerificationCodeCommandOutput> {
    await this.background.sequence();
    return this.commands.attributeVerification.sendCode(command);
  }

  /**
   * Handle a VerifyUserAttribute Command from the SDK.
   */
  async verifyUserAttribute(
    command: simCognitoCommands.SimVerifyUserAttributeCommand,
  ): Promise<simCognitoCommands.SimVerifyUserAttributeCommandOutput> {
    await this.background.sequence();
    return this.commands.attributeVerification.verify(command);
  }

  /**
   * Handle a ChangePassword Command from the SDK.
   */
  async changePassword(
    command: simCognitoCommands.SimChangePasswordCommand,
  ): Promise<simCognitoCommands.SimChangePasswordCommandOutput> {
    await this.background.sequence();
    return this.commands.selfAccount.changePassword(command);
  }

  /**
   * Handle a DeleteUser Command from the SDK.
   */
  async deleteUser(
    command: simCognitoCommands.SimDeleteUserCommand,
  ): Promise<simCognitoCommands.SimDeleteUserCommandOutput> {
    await this.background.sequence();
    return this.commands.selfAccount.deleteUser(command);
  }
}
