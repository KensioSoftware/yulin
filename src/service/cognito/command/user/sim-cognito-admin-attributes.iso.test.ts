import {
  AdminDeleteUserAttributesCommand,
  AdminUpdateUserAttributesCommand,
  VerifyUserAttributeCommand,
  type AttributeType,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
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
  makeTriggerPool,
  makeTriggerUser,
  triggerFunctionArn,
  type SimCognitoTriggerPool,
} from "../../../../../test/cognito/trigger-fixture.js";
import { recordingTriggerHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";
import { signInToTriggerPool } from "../../../../../test/cognito/trigger-token-fixture.js";

describe("sim Cognito admin attribute updates", () => {
  async function update(
    pool: Pick<SimCognitoSignedInSetUp, "cognito" | "userPoolId">,
    attributes: AttributeType[],
    username: string = simCognitoUsername,
  ): Promise<void> {
    await pool.cognito.adminUpdateUserAttributes(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: pool.userPoolId,
        Username: username,
        UserAttributes: attributes,
        ClientMetadata: { source: "back-office" },
      }),
    );
  }

  async function poolHoldingEmails(): Promise<SimCognitoSignedInSetUp> {
    return await simCognitoSignedIn({
      pool: {
        AutoVerifiedAttributes: ["email"],
        UserAttributeUpdateSettings: {
          AttributesRequireVerificationBeforeUpdate: ["email"],
        },
      },
      attributes: [
        { Name: "email", Value: faker.internet.email() },
        { Name: "email_verified", Value: "true" },
      ],
    });
  }

  it("sends nothing for an email declared verified", async () => {
    // Given a pool that holds a new email back until it is verified.
    const pool = await poolHoldingEmails();
    const sent = pool.cognito.userPool(pool.userPoolId).sentMessages().length;
    const email = faker.internet.email();

    // When an administrator changes the email and declares it verified.
    await update(pool, [
      { Name: "email", Value: email },
      { Name: "email_verified", Value: "true" },
    ]);

    // Then the user has it at once, and no code went out.
    assertIdentical(await simCognitoAttribute(pool, "email"), email);
    assertIdentical(await simCognitoAttribute(pool, "email_verified"), "true");
    assertArrayLength(
      pool.cognito.userPool(pool.userPoolId).sentMessages(),
      sent,
    );
  });

  it("settles a held email by declaring it verified", async () => {
    // Given a user with a new email waiting to be verified.
    const pool = await poolHoldingEmails();
    const email = faker.internet.email();

    await update(pool, [{ Name: "email", Value: email }]);

    // When an administrator declares the email verified.
    await update(pool, [{ Name: "email_verified", Value: "true" }]);

    // Then the new email takes over.
    assertIdentical(await simCognitoAttribute(pool, "email"), email);
    assertIdentical(await simCognitoAttribute(pool, "email_verified"), "true");
  });

  it("refuses settling a held email another user has since taken", async () => {
    // Given a user holding a new email back, in a pool signed into by email.
    const pool = await simCognitoAliasPool({
      pool: {
        AutoVerifiedAttributes: ["email"],
        UserAttributeUpdateSettings: {
          AttributesRequireVerificationBeforeUpdate: ["email"],
        },
      },
    });
    const username = await simCognitoAliasUser(pool);
    const contested = faker.internet.email();

    await update(pool, [{ Name: "email", Value: contested }], username);

    // When an administrator declares it verified after another user signs up
    // with that address.
    await simCognitoAliasUser(pool, contested);

    const error = await assertThrowsErrorAsync(async () => {
      await update(pool, [{ Name: "email_verified", Value: "true" }], username);
    });

    // Then it is refused as an address already in use.
    assertIdentical(error.name, "AliasExistsException");
  });

  it("retires every superseded code before sending the first message", async () => {
    // Given a pool verifying both addresses, whose CustomMessage trigger reads
    // the phone number's code while a message is going out.
    const seen: (string | undefined)[] = [];
    const pool: SimCognitoTriggerPool = await makeTriggerPool({
      triggers: { CustomMessage: triggerFunctionArn },
      handler: (event: unknown) => {
        seen.push(
          pool.cognito
            .userPool(pool.userPoolId)
            .attributeVerificationCode(simCognitoUsername, "phone_number"),
        );

        return event;
      },
      autoVerifiedAttributes: ["email", "phone_number"],
    });

    await makeTriggerUser(pool);
    await update(pool, [{ Name: "phone_number", Value: "+15555550100" }]);

    // When an update changes both addresses.
    await update(pool, [
      { Name: "email", Value: faker.internet.email() },
      { Name: "phone_number", Value: "+15555550101" },
    ]);

    // Then the old phone number's code was gone before the email was sent.
    const [emailSend, phoneSend] = seen.slice(-2);

    assertUndefined(emailSend);
    assertNonNullable(phoneSend);
  });

  it("refuses an old phone code while the first message is going out", async () => {
    // Given a signed-in user with a code for a phone number, in a pool whose
    // CustomMessage trigger submits that code when an email is going out.
    const refusals: string[] = [];
    const submissions: (() => Promise<void>)[] = [];
    const pool = await makeTriggerPool({
      triggers: { CustomMessage: triggerFunctionArn },
      handler: async (event: unknown) => {
        await Promise.all(
          submissions.map(async (submit) => {
            await submit();
          }),
        );

        return event;
      },
      autoVerifiedAttributes: ["email", "phone_number"],
    });

    await makeTriggerUser(pool);
    await update(pool, [{ Name: "phone_number", Value: "+15555550100" }]);

    const { accessToken } = await signInToTriggerPool(pool);
    const userPool = pool.cognito.userPool(pool.userPoolId);
    const oldCode = userPool.attributeVerificationCode(
      simCognitoUsername,
      "phone_number",
    );

    assertNonNullable(oldCode);

    submissions.push(async () => {
      const error = await assertThrowsErrorAsync(async () => {
        await pool.cognito.verifyUserAttribute(
          new VerifyUserAttributeCommand({
            AccessToken: accessToken,
            AttributeName: "phone_number",
            Code: oldCode,
          }),
        );
      });

      refusals.push(error.name);
    });

    // When an update changes both addresses.
    await update(pool, [
      { Name: "email", Value: faker.internet.email() },
      { Name: "phone_number", Value: "+15555550101" },
    ]);

    // Then the old code was refused as the email went out.
    assertIdentical(refusals[0], "ExpiredCodeException");
  });

  it("passes its metadata to the CustomMessage trigger", async () => {
    // Given a pool that verifies emails, with a CustomMessage trigger.
    const events: { triggerSource: string; request: object }[] = [];
    const pool = await makeTriggerPool({
      triggers: { CustomMessage: triggerFunctionArn },
      handler: recordingTriggerHandler(events),
      autoVerifiedAttributes: ["email"],
    });

    await makeTriggerUser(pool);

    // When an administrator changes the user's email.
    await update(pool, [{ Name: "email", Value: faker.internet.email() }]);

    // Then the trigger worded the message, reading the metadata.
    const event = events.at(-1);

    assertIdentical(event?.triggerSource, "CustomMessage_UpdateUserAttribute");
    assertStringIncludes(JSON.stringify(event.request), "back-office");
  });

  it("deletes a user's attributes", async () => {
    // Given a user with a nickname.
    const pool = await simCognitoSignedIn({
      attributes: [{ Name: "nickname", Value: faker.person.firstName() }],
    });

    // When an administrator deletes it, along with one the user never had.
    await pool.cognito.adminDeleteUserAttributes(
      new AdminDeleteUserAttributesCommand({
        UserPoolId: pool.userPoolId,
        Username: simCognitoUsername,
        UserAttributeNames: ["nickname", "website"],
      }),
    );

    // Then it is gone.
    assertUndefined(await simCognitoAttribute(pool, "nickname"));
  });
});
