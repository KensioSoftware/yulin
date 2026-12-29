import {
  DeleteUserAttributesCommand,
  InitiateAuthCommand,
  UpdateUserAttributesCommand,
  VerifyUserAttributeCommand,
  type AttributeType,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoAliasEmail,
  simCognitoAliasPassword,
  simCognitoAliasPool,
  simCognitoAliasUser,
} from "../../../../../test/cognito/sign-in-alias-fixture.js";
import {
  simCognitoAttribute,
  simCognitoSignedIn,
  simCognitoUsername,
  type SimCognitoSignedInSetUp,
} from "../../../../../test/cognito/signed-in-fixture.js";
import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";
import type { SimUpdateUserAttributesCommandOutput } from "./self-service.command.js";

describe("sim Cognito self-service attributes", () => {
  type SignedIn = Pick<SimCognitoSignedInSetUp, "accessToken" | "cognito">;

  async function update(
    signedIn: SignedIn,
    attributes: AttributeType[],
  ): Promise<SimUpdateUserAttributesCommandOutput> {
    return await signedIn.cognito.updateUserAttributes(
      new UpdateUserAttributesCommand({
        AccessToken: signedIn.accessToken,
        UserAttributes: attributes,
      }),
    );
  }

  async function verify(
    signedIn: SignedIn,
    code: string | undefined,
  ): Promise<void> {
    await signedIn.cognito.verifyUserAttribute(
      new VerifyUserAttributeCommand({
        AccessToken: signedIn.accessToken,
        AttributeName: "email",
        Code: code,
      }),
    );
  }

  it("changes an attribute of the signed-in user", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();
    const nickname = faker.person.firstName();

    // When it gives itself a nickname.
    const answer = await update(signedIn, [
      { Name: "nickname", Value: nickname },
    ]);

    // Then the user has it, and nothing was sent for it.
    assertIdentical(await simCognitoAttribute(signedIn, "nickname"), nickname);
    assertArrayEmpty(answer.CodeDeliveryDetailsList ?? []);
  });

  it("sends a code to a changed email and verifies it", async () => {
    // Given a user with a verified email, in a pool that verifies emails.
    const signedIn = await simCognitoSignedIn({
      pool: { AutoVerifiedAttributes: ["email"] },
      attributes: [
        { Name: "email", Value: faker.internet.email() },
        { Name: "email_verified", Value: "true" },
      ],
    });
    const pool = signedIn.cognito.userPool(signedIn.userPoolId);
    const email = faker.internet.email();

    // When the user changes its email.
    const answer = await update(signedIn, [{ Name: "email", Value: email }]);

    // Then the new address is unverified, and a code went to it.
    assertIdentical(await simCognitoAttribute(signedIn, "email"), email);
    assertIdentical(
      await simCognitoAttribute(signedIn, "email_verified"),
      "false",
    );
    assertArrayLength(answer.CodeDeliveryDetailsList ?? [], 1);
    assertIdentical(
      answer.CodeDeliveryDetailsList?.[0]?.AttributeName,
      "email",
    );
    assertIdentical(pool.sentMessages().at(-1)?.recipient, email);

    // And that code verifies it.
    await verify(
      signedIn,
      pool.attributeVerificationCode(simCognitoUsername, "email"),
    );
    assertIdentical(
      await simCognitoAttribute(signedIn, "email_verified"),
      "true",
    );
  });

  it("keeps the original email until the new one is verified", async () => {
    // Given a pool that holds a new email back until it is verified.
    const original = faker.internet.email();
    const signedIn = await simCognitoSignedIn({
      pool: {
        AutoVerifiedAttributes: ["email"],
        UserAttributeUpdateSettings: {
          AttributesRequireVerificationBeforeUpdate: ["email"],
        },
      },
      attributes: [
        { Name: "email", Value: original },
        { Name: "email_verified", Value: "true" },
      ],
    });
    const pool = signedIn.cognito.userPool(signedIn.userPoolId);
    const email = faker.internet.email();

    // When the user changes its email.
    await update(signedIn, [{ Name: "email", Value: email }]);

    // Then it still has the original, and it is still verified.
    assertIdentical(await simCognitoAttribute(signedIn, "email"), original);
    assertIdentical(
      await simCognitoAttribute(signedIn, "email_verified"),
      "true",
    );

    // When the user answers with the code sent to the new address.
    await verify(
      signedIn,
      pool.attributeVerificationCode(simCognitoUsername, "email"),
    );

    // Then the new address takes over.
    assertIdentical(await simCognitoAttribute(signedIn, "email"), email);
    assertIdentical(
      await simCognitoAttribute(signedIn, "email_verified"),
      "true",
    );
  });

  it("refuses a held email another user has since taken", async () => {
    // Given a user holding a new email back, in a pool signed into by email.
    const setUp = await simCognitoAliasPool({
      pool: {
        AutoVerifiedAttributes: ["email"],
        UserAttributeUpdateSettings: {
          AttributesRequireVerificationBeforeUpdate: ["email"],
        },
      },
    });
    const username = await simCognitoAliasUser(setUp);
    const answer = await setUp.cognito.initiateAuth(
      new InitiateAuthCommand({
        ClientId: setUp.clientId,
        AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: {
          USERNAME: simCognitoAliasEmail,
          PASSWORD: simCognitoAliasPassword,
        },
      }),
    );
    const accessToken = answer.AuthenticationResult?.AccessToken;

    assertNonNullable(accessToken);

    const signedIn = { ...setUp, accessToken };
    const contested = faker.internet.email();

    await update(signedIn, [{ Name: "email", Value: contested }]);

    // When another user signs up with that address before it is verified.
    await simCognitoAliasUser(setUp, contested);

    const error = await assertThrowsErrorAsync(async () => {
      await verify(
        signedIn,
        setUp.cognito
          .userPool(setUp.userPoolId)
          .attributeVerificationCode(username, "email"),
      );
    });

    // Then verifying it is refused as an address already in use.
    assertIdentical(error.name, "AliasExistsException");
  });

  it("refuses a user verifying itself by writing the flag", async () => {
    // Given a signed-in user with an unverified email.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "email", Value: faker.internet.email() }],
    });

    // When it writes, or deletes, its own email_verified.
    const errors = await Promise.all([
      assertThrowsErrorAsync(async () => {
        await update(signedIn, [{ Name: "email_verified", Value: "true" }]);
      }),
      assertThrowsErrorAsync(async () => {
        await signedIn.cognito.deleteUserAttributes(
          new DeleteUserAttributesCommand({
            AccessToken: signedIn.accessToken,
            UserAttributeNames: ["email_verified"],
          }),
        );
      }),
    ]);

    // Then both are refused.
    for (const error of errors) {
      assertInstanceOf(error, SimCognitoNotAuthorizedException);
      assertStringIncludes(error.message, "unauthorized attribute");
    }
  });

  it("writes nothing when one attribute of an update is refused", async () => {
    // Given a signed-in user.
    const signedIn = await simCognitoSignedIn();

    // When it changes one attribute the pool has and one it has not.
    const error = await assertThrowsErrorAsync(async () => {
      await update(signedIn, [
        { Name: "nickname", Value: faker.person.firstName() },
        { Name: "custom:plan", Value: "pro" },
      ]);
    });

    // Then the update is refused whole.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertUndefined(await simCognitoAttribute(signedIn, "nickname"));
  });

  it("deletes attributes by name or by a blank value", async () => {
    // Given a user with a nickname and a verified email.
    const signedIn = await simCognitoSignedIn({
      attributes: [
        { Name: "nickname", Value: faker.person.firstName() },
        { Name: "email", Value: faker.internet.email() },
        { Name: "email_verified", Value: "true" },
      ],
    });

    // When it blanks one and deletes the other.
    await update(signedIn, [{ Name: "nickname", Value: "" }]);
    await signedIn.cognito.deleteUserAttributes(
      new DeleteUserAttributesCommand({
        AccessToken: signedIn.accessToken,
        UserAttributeNames: ["email"],
      }),
    );

    // Then both are gone, and so is the flag that went with the email.
    assertUndefined(await simCognitoAttribute(signedIn, "nickname"));
    assertUndefined(await simCognitoAttribute(signedIn, "email"));
    assertUndefined(await simCognitoAttribute(signedIn, "email_verified"));
  });

  it("refuses deleting an attribute the pool requires", async () => {
    // Given a pool that requires an email of every user.
    const signedIn = await simCognitoSignedIn({
      pool: { Schema: [{ Name: "email", Required: true, Mutable: true }] },
      attributes: [{ Name: "email", Value: faker.internet.email() }],
    });

    // When the user deletes it.
    const error = await assertThrowsErrorAsync(async () => {
      await signedIn.cognito.deleteUserAttributes(
        new DeleteUserAttributesCommand({
          AccessToken: signedIn.accessToken,
          UserAttributeNames: ["email"],
        }),
      );
    });

    // Then it is refused as required.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "requires it");
  });
});
