import {
  AdminDeleteUserAttributesCommand,
  ChangePasswordCommand,
  CognitoIdentityProviderClient,
  DeleteUserAttributesCommand,
  DeleteUserCommand,
  GetUserAttributeVerificationCodeCommand,
  UpdateUserAttributesCommand,
  VerifyUserAttributeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import { assertArrayEmpty, assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoAttribute,
  simCognitoPassword,
  simCognitoSignedIn,
  simCognitoUsername,
} from "../../../../test/cognito/signed-in-fixture.js";
import { SimSdk } from "../../../sdk/index.js";

describe("Cognito self-service SDK interception", () => {
  it("routes every self-service Command through the client", async () => {
    // Given an intercepted client, and a signed-in user.
    const signedIn = await simCognitoSignedIn({
      attributes: [{ Name: "nickname", Value: faker.person.firstName() }],
    });
    const { simAws, userPoolId, accessToken: AccessToken } = signedIn;
    using simSdk = new SimSdk({ simAws });
    simSdk.intercept(CognitoIdentityProviderClient);

    const client = new CognitoIdentityProviderClient({ region: "eu-west-2" });
    const pool = signedIn.cognito.userPool(userPoolId);

    // When it gives itself an email and verifies it.
    await client.send(
      new UpdateUserAttributesCommand({
        AccessToken,
        UserAttributes: [
          { Name: "email", Value: faker.internet.email() },
          { Name: "website", Value: faker.internet.url() },
        ],
      }),
    );
    await client.send(
      new GetUserAttributeVerificationCodeCommand({
        AccessToken,
        AttributeName: "email",
      }),
    );
    await client.send(
      new VerifyUserAttributeCommand({
        AccessToken,
        AttributeName: "email",
        Code: pool.attributeVerificationCode(simCognitoUsername, "email"),
      }),
    );

    // Then the email is verified.
    assertIdentical(
      await simCognitoAttribute(signedIn, "email_verified"),
      "true",
    );

    // When the rest of the commands are sent.
    await client.send(
      new DeleteUserAttributesCommand({
        AccessToken,
        UserAttributeNames: ["website"],
      }),
    );
    await client.send(
      new AdminDeleteUserAttributesCommand({
        UserPoolId: userPoolId,
        Username: simCognitoUsername,
        UserAttributeNames: ["nickname"],
      }),
    );
    await client.send(
      new ChangePasswordCommand({
        AccessToken,
        PreviousPassword: simCognitoPassword,
        ProposedPassword: "Ev3nBetter!",
      }),
    );
    await client.send(new DeleteUserCommand({ AccessToken }));

    // Then the user is gone from the pool.
    assertArrayEmpty(pool.users);
  });
});
