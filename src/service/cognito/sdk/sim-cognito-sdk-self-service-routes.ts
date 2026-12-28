import type { SimSdkCommandRoute } from "../../../sdk/index.js";
import type * as simCognitoCommands from "../command/user/self-service.command.js";
import type { SimCognitoIdentityProvider } from "../sim-cognito-identity-provider.js";

/**
 * The SDK Command routes for what a signed-in user does to its own account.
 *
 * None of them reads a caller from the SDK context, because real Cognito
 * authorizes each with the user's access token and no IAM policy at all.
 */
export function simCognitoSdkSelfServiceRoutes(
  simCognito: SimCognitoIdentityProvider,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "UpdateUserAttributesCommand",
      async (command): Promise<unknown> =>
        await simCognito.updateUserAttributes(
          command as simCognitoCommands.SimUpdateUserAttributesCommand,
        ),
    ],
    [
      "DeleteUserAttributesCommand",
      async (command): Promise<unknown> =>
        await simCognito.deleteUserAttributes(
          command as simCognitoCommands.SimDeleteUserAttributesCommand,
        ),
    ],
    [
      "GetUserAttributeVerificationCodeCommand",
      async (command): Promise<unknown> =>
        await simCognito.getUserAttributeVerificationCode(
          command as simCognitoCommands.SimGetUserAttributeVerificationCodeCommand,
        ),
    ],
    [
      "VerifyUserAttributeCommand",
      async (command): Promise<unknown> =>
        await simCognito.verifyUserAttribute(
          command as simCognitoCommands.SimVerifyUserAttributeCommand,
        ),
    ],
    [
      "ChangePasswordCommand",
      async (command): Promise<unknown> =>
        await simCognito.changePassword(
          command as simCognitoCommands.SimChangePasswordCommand,
        ),
    ],
    [
      "DeleteUserCommand",
      async (command): Promise<unknown> =>
        await simCognito.deleteUser(
          command as simCognitoCommands.SimDeleteUserCommand,
        ),
    ],
  ];
}
