import {
  AdminDeleteUserAttributesCommand,
  AdminUpdateUserAttributesCommand,
  type AttributeType,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker";
import {
  assertArrayLength,
  assertIdentical,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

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
} from "../../../../../test/cognito/trigger-fixture.js";
import { recordingTriggerHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";

describe("sim Cognito admin attribute updates", () => {
  async function update(
    pool: Pick<SimCognitoSignedInSetUp, "cognito" | "userPoolId">,
    attributes: AttributeType[],
  ): Promise<void> {
    await pool.cognito.adminUpdateUserAttributes(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: pool.userPoolId,
        Username: simCognitoUsername,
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
