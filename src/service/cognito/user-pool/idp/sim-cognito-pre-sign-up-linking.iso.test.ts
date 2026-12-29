import { AdminDisableUserCommand } from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertObjectMatches,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simCognitoSignedInAtApple } from "../../../../../test/cognito/apple-provider-fixture.js";
import {
  simCognitoLinkingPool,
  simCognitoSignInThrough,
  simCognitoUsernamesIn,
} from "../../../../../test/cognito/linked-sign-in-fixture.js";

describe("A sim Cognito federated sign-in its PreSignUp trigger links", () => {
  it("lands a first sign-in on the user its PreSignUp trigger linked it to", async () => {
    // Given alice, with a password, and a PreSignUp trigger that links a
    // first federated sign-in at her address to her.
    const setUp = await simCognitoLinkingPool();
    const subject = `001234.${faker.string.hexadecimal({ length: 32, prefix: "" })}.0987`;
    simCognitoSignedInAtApple(setUp, subject, { email: "alice@example.com" });

    // When she signs in through Apple for the first time.
    const claims = await simCognitoSignInThrough(setUp, "SignInWithApple");

    // Then she reaches her own account, and the pool holds no Apple user.
    assertIdentical(claims["cognito:username"], "alice");
    assertObjectMatches(claims["identities"], [
      { userId: subject, providerName: "SignInWithApple", primary: "false" },
    ]);
    assertArrayEquals(simCognitoUsernamesIn(setUp), ["alice"]);
  });

  it("creates a user as before where PreSignUp links nothing", async () => {
    // Given the same trigger, and nobody at the address Apple sends.
    const setUp = await simCognitoLinkingPool();
    const subject = `001234.${faker.string.hexadecimal({ length: 32, prefix: "" })}.0987`;
    simCognitoSignedInAtApple(setUp, subject, {
      email: faker.internet.email(),
    });

    // When that person signs in through Apple.
    const claims = await simCognitoSignInThrough(setUp, "SignInWithApple");

    // Then they get a user of their own.
    assertIdentical(claims["cognito:username"], `SignInWithApple_${subject}`);
    assertArrayEquals(simCognitoUsernamesIn(setUp), [
      "alice",
      `SignInWithApple_${subject}`,
    ]);
  });

  it("refuses a sign-in PreSignUp linked to a disabled user", async () => {
    // Given alice, disabled, and the linking trigger.
    const setUp = await simCognitoLinkingPool();
    await setUp.cognito.adminDisableUser(
      new AdminDisableUserCommand({
        UserPoolId: setUp.userPoolId,
        Username: "alice",
      }),
    );
    simCognitoSignedInAtApple(setUp, faker.string.alphanumeric(20), {
      email: "alice@example.com",
    });

    // When she signs in through Apple.
    const error = await assertThrowsErrorAsync(async () => {
      await simCognitoSignInThrough(setUp, "SignInWithApple");
    });

    // Then the sign-in is refused, and no Apple user was made.
    assertIdentical(error.name, "NotAuthorizedException");
    assertArrayEquals(simCognitoUsernamesIn(setUp), ["alice"]);
  });
});
