import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminGetUserCommand,
  AdminLinkProviderForUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertObjectMatches,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { DEFAULT_SIM_AWS_ACCOUNT_ID } from "../../../aws/sim-aws-account.js";
import {
  simCognitoHosted,
  simCognitoLocalUser,
  simCognitoSignedInAtGoogle,
  type SimCognitoHostedSetUp,
} from "../../../../../test/cognito/federation-fixture.js";
import {
  simCognitoSignInThrough,
  simCognitoUsernamesIn,
} from "../../../../../test/cognito/linked-sign-in-fixture.js";
import { recordingTriggerHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";
import { triggerFunctionArnIn } from "../../../../../test/cognito/trigger-fixture.js";

describe("A sim Cognito federated sign-in through a linked identity", () => {
  const functionArn = triggerFunctionArnIn(
    "eu-west-2",
    DEFAULT_SIM_AWS_ACCOUNT_ID,
  );

  /** Link a Google subject to alice, the pool's own user. */
  async function linkGoogleToAlice(
    setUp: SimCognitoHostedSetUp,
    subject: string,
  ): Promise<void> {
    await setUp.cognito.adminLinkProviderForUser(
      new AdminLinkProviderForUserCommand({
        UserPoolId: setUp.userPoolId,
        DestinationUser: {
          ProviderName: "Cognito",
          ProviderAttributeValue: "alice",
        },
        SourceUser: {
          ProviderName: "Google",
          ProviderAttributeName: "Cognito_Subject",
          ProviderAttributeValue: subject,
        },
      }),
    );
  }

  it("signs a linked subject in as the user it was linked to", async () => {
    // Given alice, with a Google subject linked to her before it ever signed
    // in.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);
    await linkGoogleToAlice(setUp, subject);
    simCognitoSignedInAtGoogle(setUp, subject, {
      email: "alice@example.com",
      given_name: "Alice",
    });

    // When that subject signs in through Google.
    const claims = await simCognitoSignInThrough(setUp, "Google");

    // Then the tokens are alice's, carrying the linked identity, and the pool
    // made no user for the subject.
    assertIdentical(claims["cognito:username"], "alice");
    assertObjectMatches(claims["identities"], [
      { userId: subject, providerName: "Google", primary: "false" },
    ]);
    assertArrayEquals(simCognitoUsernamesIn(setUp), ["alice"]);
  });

  it("follows the link past a user named like the subject", async () => {
    // Given alice with a Google subject linked, and a pool user an admin
    // created under the name Cognito generates for that subject.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);
    await setUp.cognito.adminCreateUser(
      new AdminCreateUserCommand({
        UserPoolId: setUp.userPoolId,
        Username: `Google_${subject}`,
      }),
    );
    await linkGoogleToAlice(setUp, subject);
    simCognitoSignedInAtGoogle(setUp, subject, {
      email: "alice@example.com",
    });

    // When that subject signs in through Google.
    const claims = await simCognitoSignInThrough(setUp, "Google");

    // Then it signs in as alice, the user the link names.
    assertIdentical(claims["cognito:username"], "alice");
  });

  it("brings the mapped attributes up to date on the linked user", async () => {
    // Given alice, with a Google subject linked, and Google holding a given
    // name she has not been given.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);
    const givenName = faker.person.firstName();
    await linkGoogleToAlice(setUp, subject);
    simCognitoSignedInAtGoogle(setUp, subject, {
      email: "alice@example.com",
      given_name: givenName,
    });

    // When the subject signs in.
    await simCognitoSignInThrough(setUp, "Google");

    // Then alice holds the given name Google mapped onto her, as AWS updates
    // a linked profile from the claims of each sign-in.
    const described = await setUp.cognito.adminGetUser(
      new AdminGetUserCommand({
        UserPoolId: setUp.userPoolId,
        Username: "alice",
      }),
    );
    assertIdentical(
      described.UserAttributes?.find((each) => each.Name === "given_name")
        ?.Value,
      givenName,
    );
  });

  it("runs the authentication triggers, not the sign-up ones", async () => {
    // Given alice with a Google subject linked, in a pool recording its
    // triggers.
    const events: unknown[] = [];
    const setUp = await simCognitoHosted({
      triggers: {
        PreSignUp: functionArn,
        PostConfirmation: functionArn,
        PreAuthentication: functionArn,
        PostAuthentication: functionArn,
      },
      handler: recordingTriggerHandler(events),
    });
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);
    await linkGoogleToAlice(setUp, subject);
    simCognitoSignedInAtGoogle(setUp, subject, { email: "alice@example.com" });
    events.length = 0;

    // When the subject signs in.
    await simCognitoSignInThrough(setUp, "Google");

    // Then alice is authenticated, since she already exists.
    assertArrayEquals(
      events.map((event) => (event as { triggerSource: string }).triggerSource),
      ["PreAuthentication_Authentication", "PostAuthentication_Authentication"],
    );
  });

  it("refuses a linked subject whose user is disabled", async () => {
    // Given alice, disabled, with a Google subject linked.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);
    await linkGoogleToAlice(setUp, subject);
    await setUp.cognito.adminDisableUser(
      new AdminDisableUserCommand({
        UserPoolId: setUp.userPoolId,
        Username: "alice",
      }),
    );
    simCognitoSignedInAtGoogle(setUp, subject, { email: "alice@example.com" });

    // When the subject signs in.
    const error = await assertThrowsErrorAsync(async () => {
      await simCognitoSignInThrough(setUp, "Google");
    });

    // Then the sign-in is refused, as it would be for alice herself.
    assertIdentical(error.name, "NotAuthorizedException");
  });
});
