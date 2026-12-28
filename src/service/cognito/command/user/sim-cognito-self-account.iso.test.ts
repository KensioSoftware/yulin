import {
  AdminGetUserCommand,
  AdminResetUserPasswordCommand,
  AdminSetUserPasswordCommand,
  ChangePasswordCommand,
  DeleteUserCommand,
  GetUserCommand,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoPassword,
  simCognitoSignedIn,
  simCognitoUsername,
  type SimCognitoSignedInSetUp,
} from "../../../../../test/cognito/signed-in-fixture.js";
import {
  SimCognitoInvalidParameterException,
  SimCognitoInvalidPasswordException,
  SimCognitoNotAuthorizedException,
  SimCognitoUserNotFoundException,
} from "../../error/sim-cognito.error.js";
import type { SimInitiateAuthCommandOutput } from "../auth/auth.command.js";

const chosenPassword = "Ev3nBetter!";

describe("sim Cognito self-service account", () => {
  async function changePassword(
    signedIn: SimCognitoSignedInSetUp,
    previous: string | undefined,
    proposed = chosenPassword,
  ): Promise<void> {
    await signedIn.cognito.changePassword(
      new ChangePasswordCommand({
        AccessToken: signedIn.accessToken,
        PreviousPassword: previous,
        ProposedPassword: proposed,
      }),
    );
  }

  async function authenticate(
    signedIn: SimCognitoSignedInSetUp,
    password: string,
  ): Promise<SimInitiateAuthCommandOutput> {
    return await signedIn.cognito.initiateAuth(
      new InitiateAuthCommand({
        ClientId: signedIn.clientId,
        AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: { USERNAME: simCognitoUsername, PASSWORD: password },
      }),
    );
  }

  async function signIn(
    signedIn: SimCognitoSignedInSetUp,
    password: string,
  ): Promise<string | undefined> {
    const answer = await authenticate(signedIn, password);

    return answer.AuthenticationResult?.AccessToken;
  }

  it("changes the password and leaves the session alone", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();

    // When it changes its password.
    await changePassword(signedIn, simCognitoPassword);

    // Then the new password signs in and the old one does not.
    assertNonNullable(await signIn(signedIn, chosenPassword));

    const refused = await assertThrowsErrorAsync(async () => {
      await signIn(signedIn, simCognitoPassword);
    });

    assertInstanceOf(refused, SimCognitoNotAuthorizedException);

    // And the access token it had still answers.
    const read = await signedIn.cognito.getUser(
      new GetUserCommand({ AccessToken: signedIn.accessToken }),
    );

    assertIdentical(read.Username, simCognitoUsername);
  });

  it("refuses a change the current password does not back", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();

    // When it gives the wrong current password, or none.
    const wrong = await assertThrowsErrorAsync(async () => {
      await changePassword(signedIn, "N0tThePassword!");
    });
    const missing = await assertThrowsErrorAsync(async () => {
      await changePassword(signedIn, undefined);
    });

    // Then both are refused.
    assertInstanceOf(wrong, SimCognitoNotAuthorizedException);
    assertStringIncludes(wrong.message, "Incorrect username or password.");
    assertInstanceOf(missing, SimCognitoInvalidParameterException);
  });

  it("holds the new password to the pool's policy", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();

    // When it chooses a password with nothing but lower case letters.
    const error = await assertThrowsErrorAsync(async () => {
      await changePassword(signedIn, simCognitoPassword, "alllowercase");
    });

    // Then the policy refuses it.
    assertInstanceOf(error, SimCognitoInvalidPasswordException);
  });

  it("refuses a change while an administrator's reset is waiting", async () => {
    // Given a signed-in user whose password an administrator then reset.
    const signedIn = await simCognitoSignedIn({
      pool: { AutoVerifiedAttributes: ["email"] },
      attributes: [
        { Name: "email", Value: "alice@example.com" },
        { Name: "email_verified", Value: "true" },
      ],
    });

    await signedIn.cognito.adminResetUserPassword(
      new AdminResetUserPasswordCommand({
        UserPoolId: signedIn.userPoolId,
        Username: simCognitoUsername,
      }),
    );

    // When the user changes its password with the token it still holds.
    const error = await assertThrowsErrorAsync(async () => {
      await changePassword(signedIn, simCognitoPassword);
    });

    // Then it is told to finish the reset.
    assertIdentical(error.name, "PasswordResetRequiredException");
  });

  it("refuses a change backed by an expired temporary password", async () => {
    // Given a signed-in user an administrator then gave a temporary password.
    const signedIn = await simCognitoSignedIn({
      explicitAuthFlows: [
        "ALLOW_USER_PASSWORD_AUTH",
        "ALLOW_REFRESH_TOKEN_AUTH",
      ],
    });
    const { AuthenticationResult: session } = await authenticate(
      signedIn,
      simCognitoPassword,
    );
    const temporary = "Temp0rary!";

    assertNonNullable(session?.RefreshToken);
    await signedIn.cognito.adminSetUserPassword(
      new AdminSetUserPasswordCommand({
        UserPoolId: signedIn.userPoolId,
        Username: simCognitoUsername,
        Password: temporary,
        Permanent: false,
      }),
    );

    // When the password has expired, and the user renews its session and
    // changes it.
    await signedIn.simAws.clock().advanceBy({ hours: 24 * 7 });

    const renewed = await signedIn.cognito.initiateAuth(
      new InitiateAuthCommand({
        ClientId: signedIn.clientId,
        AuthFlow: "REFRESH_TOKEN_AUTH",
        AuthParameters: { REFRESH_TOKEN: session.RefreshToken },
      }),
    );
    const accessToken = renewed.AuthenticationResult?.AccessToken;

    assertNonNullable(accessToken);

    const error = await assertThrowsErrorAsync(async () => {
      await changePassword({ ...signedIn, accessToken }, temporary);
    });

    // Then the change is refused as a sign-in would be.
    assertInstanceOf(error, SimCognitoNotAuthorizedException);
    assertStringIncludes(error.message, "Temporary password has expired");
  });

  it("deletes the signed-in user", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();

    // When it deletes itself.
    await signedIn.cognito.deleteUser(
      new DeleteUserCommand({ AccessToken: signedIn.accessToken }),
    );

    // Then the pool has no such user, and its token answers nothing.
    const missing = await assertThrowsErrorAsync(async () => {
      await signedIn.cognito.adminGetUser(
        new AdminGetUserCommand({
          UserPoolId: signedIn.userPoolId,
          Username: simCognitoUsername,
        }),
      );
    });

    assertInstanceOf(missing, SimCognitoUserNotFoundException);

    await assertThrowsErrorAsync(async () => {
      await signedIn.cognito.getUser(
        new GetUserCommand({ AccessToken: signedIn.accessToken }),
      );
    });
  });

  it("refuses a request with no access token", async () => {
    // Given a pool with a user signed in.
    const { cognito } = await simCognitoSignedIn();

    // When an application asks to delete an account, holding no token.
    const error = await assertThrowsErrorAsync(async () => {
      await cognito.deleteUser(new DeleteUserCommand({ AccessToken: "" }));
    });

    // Then it is refused, as nothing says whose account that is.
    assertIdentical(error.name, "InvalidParameterException");
  });
});
