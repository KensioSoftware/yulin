import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  DescribeUserPoolCommand,
  ForgotPasswordCommand,
  InitiateAuthCommand,
  SignUpCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoSignedIn,
  type SimCognitoSignedInSetUp,
} from "../../../../../test/cognito/signed-in-fixture.js";
import {
  SimCognitoExpiredCodeException,
  SimCognitoNotAuthorizedException,
  SimCognitoUserNotFoundException,
} from "../../error/sim-cognito.error.js";

import { requireSimCognitoUsername } from "../../user-pool/user/sim-cognito-username.js";

const temporaryPassword = "Temp0rary!";

describe("sim Cognito code and temporary password expiry", () => {
  async function signUp(pool: SimCognitoSignedInSetUp): Promise<string> {
    const username = faker.string.uuid();

    await pool.cognito.signUp(
      new SignUpCommand({
        ClientId: pool.clientId,
        Username: username,
        Password: "Sup3rSecret!",
        UserAttributes: [{ Name: "email", Value: faker.internet.email() }],
      }),
    );

    return username;
  }

  async function confirm(
    pool: SimCognitoSignedInSetUp,
    username: string,
  ): Promise<void> {
    await pool.cognito.confirmSignUp(
      new ConfirmSignUpCommand({
        ClientId: pool.clientId,
        Username: username,
        ConfirmationCode: pool.cognito
          .userPool(pool.userPoolId)
          .confirmationCode(username),
      }),
    );
  }

  async function invite(pool: SimCognitoSignedInSetUp): Promise<string> {
    const username = faker.string.uuid();

    await pool.cognito.adminCreateUser(
      new AdminCreateUserCommand({
        UserPoolId: pool.userPoolId,
        Username: username,
        TemporaryPassword: temporaryPassword,
      }),
    );

    return username;
  }

  async function challengeFor(
    pool: SimCognitoSignedInSetUp,
    username: string,
    password = temporaryPassword,
  ): Promise<string | undefined> {
    const answer = await pool.cognito.initiateAuth(
      new InitiateAuthCommand({
        ClientId: pool.clientId,
        AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: { USERNAME: username, PASSWORD: password },
      }),
    );

    return answer.ChallengeName;
  }

  it("expires a sign-up code after 24 hours", async () => {
    // Given a user that signed up nearly a day ago, and another before it.
    const pool = await simCognitoSignedIn({
      pool: { AutoVerifiedAttributes: ["email"] },
    });
    const late = await signUp(pool);

    await pool.simAws.clock().advanceBy({ minutes: 1 });

    const prompt = await signUp(pool);

    await pool.simAws.clock().advanceBy({ hours: 23, minutes: 59 });

    // When each confirms with its code.
    await confirm(pool, prompt);

    const error = await assertThrowsErrorAsync(async () => {
      await confirm(pool, late);
    });

    // Then only the one that is a day old has expired.
    assertInstanceOf(error, SimCognitoExpiredCodeException);
  });

  it("expires a password reset code after an hour", async () => {
    // Given a confirmed user that has asked for a reset code.
    const pool = await simCognitoSignedIn({
      pool: { AutoVerifiedAttributes: ["email"] },
    });
    const username = await signUp(pool);

    await confirm(pool, username);
    await pool.cognito.forgotPassword(
      new ForgotPasswordCommand({
        ClientId: pool.clientId,
        Username: username,
      }),
    );

    // When it answers an hour later.
    await pool.simAws.clock().advanceBy({ hours: 1 });

    const error = await assertThrowsErrorAsync(async () => {
      await pool.cognito.confirmForgotPassword(
        new ConfirmForgotPasswordCommand({
          ClientId: pool.clientId,
          Username: username,
          Password: "Ev3nBetter!",
          ConfirmationCode: pool.cognito
            .userPool(pool.userPoolId)
            .confirmationCode(username),
        }),
      );
    });

    // Then the code has expired.
    assertInstanceOf(error, SimCognitoExpiredCodeException);
  });

  it("expires a temporary password when the pool's policy says", async () => {
    // Given a pool whose temporary passwords last two days.
    const pool = await simCognitoSignedIn({
      pool: {
        Policies: { PasswordPolicy: { TemporaryPasswordValidityDays: 2 } },
      },
    });
    const username = await invite(pool);

    await pool.simAws.clock().advanceBy({ hours: 47 });
    assertIdentical(
      await challengeFor(pool, username),
      "NEW_PASSWORD_REQUIRED",
    );

    // When the two days have passed.
    await pool.simAws.clock().advanceBy({ hours: 1 });

    const expired = await assertThrowsErrorAsync(async () => {
      await challengeFor(pool, username);
    });
    const wrong = await assertThrowsErrorAsync(async () => {
      await challengeFor(pool, username, "N0tThePassword!");
    });

    // Then the right password says it has expired, and a wrong one says no
    // more than it ever did.
    assertInstanceOf(expired, SimCognitoNotAuthorizedException);
    assertStringIncludes(expired.message, "Temporary password has expired");
    assertStringIncludes(wrong.message, "Incorrect username or password.");

    // And another temporary password starts the period again.
    await pool.cognito.adminSetUserPassword(
      new AdminSetUserPasswordCommand({
        UserPoolId: pool.userPoolId,
        Username: username,
        Password: temporaryPassword,
        Permanent: false,
      }),
    );
    assertIdentical(
      await challengeFor(pool, username),
      "NEW_PASSWORD_REQUIRED",
    );
  });

  it("reads zero days as the default of seven", async () => {
    // Given a pool created with a zero.
    const pool = await simCognitoSignedIn({
      pool: {
        Policies: { PasswordPolicy: { TemporaryPasswordValidityDays: 0 } },
      },
    });

    // When it is described.
    const described = await pool.cognito.describeUserPool(
      new DescribeUserPoolCommand({ UserPoolId: pool.userPoolId }),
    );

    // Then its temporary passwords last a week.
    assertIdentical(
      described.UserPool?.Policies?.PasswordPolicy
        ?.TemporaryPasswordValidityDays,
      7,
    );
  });

  it("does not sign a user in by its sub", async () => {
    // Given an invited user.
    const pool = await simCognitoSignedIn();
    const username = await invite(pool);
    const { sub } = pool.cognito
      .userPool(pool.userPoolId)
      .requireUser(requireSimCognitoUsername(username));

    // When it signs in with its sub for a username.
    const error = await assertThrowsErrorAsync(async () => {
      await challengeFor(pool, sub);
    });

    // Then no such user is found.
    assertInstanceOf(error, SimCognitoUserNotFoundException);
  });
});
