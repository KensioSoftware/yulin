import {
  GetUserAttributeVerificationCodeCommand,
  InitiateAuthCommand,
  VerifyUserAttributeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoAttribute,
  simCognitoPassword,
  simCognitoSignedIn,
  simCognitoUsername,
  type SimCognitoSignedInSetUp,
} from "../../../../../test/cognito/signed-in-fixture.js";
import {
  makeTriggerPool,
  makeTriggerUser,
  triggerFunctionArn,
} from "../../../../../test/cognito/trigger-fixture.js";
import { signInToTriggerPool } from "../../../../../test/cognito/trigger-token-fixture.js";
import { recordingTriggerHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";
import {
  SimCognitoCodeMismatchException,
  SimCognitoExpiredCodeException,
  SimCognitoInvalidParameterException,
} from "../../error/sim-cognito.error.js";

describe("sim Cognito attribute verification", () => {
  async function askForCode(
    signedIn: Pick<SimCognitoSignedInSetUp, "accessToken" | "cognito">,
    name: string,
  ): Promise<string | undefined> {
    const answer = await signedIn.cognito.getUserAttributeVerificationCode(
      new GetUserAttributeVerificationCodeCommand({
        AccessToken: signedIn.accessToken,
        AttributeName: name,
        ClientMetadata: { source: "settings-page" },
      }),
    );

    return answer.CodeDeliveryDetails?.DeliveryMedium;
  }

  async function verify(
    signedIn: SimCognitoSignedInSetUp,
    name: string,
    code: string | undefined,
  ): Promise<void> {
    await signedIn.cognito.verifyUserAttribute(
      new VerifyUserAttributeCommand({
        AccessToken: signedIn.accessToken,
        AttributeName: name,
        Code: code,
      }),
    );
  }

  it("verifies a phone number with the code the user asked for", async () => {
    // Given a user with an unverified phone number.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "phone_number", Value: "+442079460000" }],
    });

    // When it asks for a code and answers with it.
    const medium = await askForCode(signedIn, "phone_number");
    const code = signedIn.cognito
      .userPool(signedIn.userPoolId)
      .attributeVerificationCode(simCognitoUsername, "phone_number");

    assertNonNullable(code);
    await verify(signedIn, "phone_number", code);

    // Then the code went by text message, and the number is verified.
    assertIdentical(medium, "SMS");
    assertIdentical(
      await simCognitoAttribute(signedIn, "phone_number_verified"),
      "true",
    );
  });

  it("refuses a wrong code, a spent one, and one a day old", async () => {
    // Given a user that has asked for a code.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "email", Value: faker.internet.email() }],
    });
    const pool = signedIn.cognito.userPool(signedIn.userPoolId);

    await askForCode(signedIn, "email");

    // When it answers with something else, then with the code twice.
    const wrong = await assertThrowsErrorAsync(async () => {
      await verify(signedIn, "email", "not-the-code");
    });
    const code = pool.attributeVerificationCode(simCognitoUsername, "email");

    await verify(signedIn, "email", code);

    const spent = await assertThrowsErrorAsync(async () => {
      await verify(signedIn, "email", code);
    });

    // Then the wrong one is a mismatch, and the spent one has expired.
    assertInstanceOf(wrong, SimCognitoCodeMismatchException);
    assertInstanceOf(spent, SimCognitoExpiredCodeException);
  });

  it("refuses a code after 24 hours", async () => {
    // Given a user that asked for a code.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "email", Value: faker.internet.email() }],
    });

    await askForCode(signedIn, "email");

    const code = signedIn.cognito
      .userPool(signedIn.userPoolId)
      .attributeVerificationCode(simCognitoUsername, "email");

    // When it signs in again a day later and answers with the code.
    await signedIn.simAws.clock().advanceBy({ hours: 24 });

    const later = await signedIn.cognito.initiateAuth(
      new InitiateAuthCommand({
        ClientId: signedIn.clientId,
        AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: {
          USERNAME: simCognitoUsername,
          PASSWORD: simCognitoPassword,
        },
      }),
    );
    const accessToken = later.AuthenticationResult?.AccessToken;

    assertNonNullable(accessToken);

    const error = await assertThrowsErrorAsync(async () => {
      await verify({ ...signedIn, accessToken }, "email", code);
    });

    // Then the code has expired.
    assertInstanceOf(error, SimCognitoExpiredCodeException);
  });

  it("refuses an attribute there is no way to verify", async () => {
    // Given a user with a nickname and no email.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "nickname", Value: faker.person.firstName() }],
    });

    // When it asks for a code for each.
    const [nickname, email] = await Promise.all(
      ["nickname", "email"].map(
        async (name) =>
          await assertThrowsErrorAsync(async () => {
            await askForCode(signedIn, name);
          }),
      ),
    );

    // Then a nickname cannot be verified, and there is no email to verify.
    assertInstanceOf(nickname, SimCognitoInvalidParameterException);
    assertInstanceOf(email, SimCognitoInvalidParameterException);
    assertStringIncludes(email.message, "has no email");
  });

  it("runs the CustomMessage trigger for the code", async () => {
    // Given a pool with a CustomMessage trigger and a signed-in user.
    const events: { triggerSource: string; request: object }[] = [];
    const pool = await makeTriggerPool({
      triggers: { CustomMessage: triggerFunctionArn },
      handler: recordingTriggerHandler(events),
    });

    await makeTriggerUser(pool);

    const signedIn = await signInToTriggerPool(pool);

    // When the user asks for a code.
    await askForCode(
      {
        cognito: pool.cognito,
        accessToken: signedIn.accessToken,
      },
      "email",
    );

    // Then the trigger was told which message it is wording.
    const event = events.at(-1);

    assertIdentical(event?.triggerSource, "CustomMessage_VerifyUserAttribute");
    assertStringIncludes(JSON.stringify(event.request), "settings-page");
  });
});
