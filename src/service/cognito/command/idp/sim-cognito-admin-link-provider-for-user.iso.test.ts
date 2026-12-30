import {
  AdminGetUserCommand,
  AdminLinkProviderForUserCommand,
  CreateIdentityProviderCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoCallbackUrl,
  simCognitoHosted,
  simCognitoLocalUser,
  simCognitoSignedInAtGoogle,
  type SimCognitoHostedSetUp,
} from "../../../../../test/cognito/federation-fixture.js";

describe("sim Cognito AdminLinkProviderForUser", () => {
  /** Link a Google subject to a user, named by its username. */
  async function linkGoogle(
    setUp: SimCognitoHostedSetUp,
    username: string,
    subject: string,
  ): Promise<void> {
    await setUp.cognito.adminLinkProviderForUser(
      new AdminLinkProviderForUserCommand({
        UserPoolId: setUp.userPoolId,
        DestinationUser: {
          ProviderName: "Cognito",
          ProviderAttributeValue: username,
        },
        SourceUser: {
          ProviderName: "Google",
          ProviderAttributeName: "Cognito_Subject",
          ProviderAttributeValue: subject,
        },
      }),
    );
  }

  /** The `identities` a user reports, parsed from the attribute's JSON. */
  async function identitiesOf(
    setUp: SimCognitoHostedSetUp,
    username: string,
  ): Promise<unknown> {
    const described = await setUp.cognito.adminGetUser(
      new AdminGetUserCommand({
        UserPoolId: setUp.userPoolId,
        Username: username,
      }),
    );
    const identities = described.UserAttributes?.find(
      (attribute) => attribute.Name === "identities",
    );
    assertNonNullable(identities?.Value);

    return JSON.parse(identities.Value);
  }

  /** Sign the subject in through Google once, so the pool creates its user. */
  async function signInAtGoogle(
    setUp: SimCognitoHostedSetUp,
    subject: string,
  ): Promise<void> {
    simCognitoSignedInAtGoogle(setUp, subject, {
      email: faker.internet.email(),
    });
    await setUp.cognito.hostedAuthorize(
      setUp.cognito.userPool(setUp.userPoolId),
      {
        response_type: "code",
        client_id: setUp.clientId,
        redirect_uri: simCognitoCallbackUrl,
        identity_provider: "Google",
      },
    );
  }

  it("records the linked identity on the user's identities attribute", async () => {
    // Given a user of the pool's own.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const subject = faker.string.numeric(21);

    // When a Google subject is linked to it.
    await linkGoogle(setUp, "alice", subject);

    // Then the user reports the identity, as one it was not created for.
    assertObjectMatches(await identitiesOf(setUp, "alice"), [
      {
        userId: subject,
        providerName: "Google",
        providerType: "Google",
        primary: "false",
      },
    ]);
  });

  it("links to a federated user named by its provider and subject", async () => {
    // Given a pool with Google and Apple providers, and a user Google created.
    const setUp = await simCognitoHosted({
      appleAttributeMapping: { email: "email" },
    });
    const googleSubject = faker.string.numeric(21);
    const appleSubject = `001234.${faker.string.hexadecimal({ length: 32, prefix: "" })}.0987`;
    await signInAtGoogle(setUp, googleSubject);

    // When an Apple subject is linked to that user, named as a Google one.
    await setUp.cognito.adminLinkProviderForUser(
      new AdminLinkProviderForUserCommand({
        UserPoolId: setUp.userPoolId,
        DestinationUser: {
          ProviderName: "Google",
          ProviderAttributeValue: googleSubject,
        },
        SourceUser: {
          ProviderName: "SignInWithApple",
          ProviderAttributeName: "Cognito_Subject",
          ProviderAttributeValue: appleSubject,
        },
      }),
    );

    // Then the user holds both, its own first.
    assertObjectMatches(await identitiesOf(setUp, `Google_${googleSubject}`), [
      { userId: googleSubject, providerName: "Google", primary: "true" },
      {
        userId: appleSubject,
        providerName: "SignInWithApple",
        primary: "false",
      },
    ]);
  });

  it("refuses a destination user the pool does not hold", async () => {
    // Given a pool with no users.
    const setUp = await simCognitoHosted();

    // When a subject is linked to a username nobody holds.
    const error = await assertThrowsErrorAsync(async () => {
      await linkGoogle(setUp, faker.string.uuid(), faker.string.numeric(21));
    });

    // Then the user is not found.
    assertIdentical(error.name, "UserNotFoundException");
  });

  it("refuses a destination named by a subject nobody signs in with", async () => {
    // Given a pool with no users.
    const setUp = await simCognitoHosted();

    // When the destination is named as a Google subject that never signed in.
    const error = await assertThrowsErrorAsync(async () => {
      await setUp.cognito.adminLinkProviderForUser(
        new AdminLinkProviderForUserCommand({
          UserPoolId: setUp.userPoolId,
          DestinationUser: {
            ProviderName: "Google",
            ProviderAttributeValue: faker.string.numeric(21),
          },
          SourceUser: {
            ProviderName: "Google",
            ProviderAttributeName: "Cognito_Subject",
            ProviderAttributeValue: faker.string.numeric(21),
          },
        }),
      );
    });

    // Then the user is not found.
    assertIdentical(error.name, "UserNotFoundException");
  });

  it("refuses a source that has already signed in, as AWS refuses a merge", async () => {
    // Given a Google subject with a user of its own, and a local user.
    const setUp = await simCognitoHosted();
    const subject = faker.string.numeric(21);
    await signInAtGoogle(setUp, subject);
    await simCognitoLocalUser(setUp);

    // When the subject is linked to the local user.
    const error = await assertThrowsErrorAsync(async () => {
      await linkGoogle(setUp, "alice", subject);
    });

    // Then it is refused with the message AWS answers.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "Merging is not currently supported");
  });

  it("refuses a source already linked to another user", async () => {
    // Given a Google subject linked to alice.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    await simCognitoLocalUser(setUp, { username: "bob" });
    const subject = faker.string.numeric(21);
    await linkGoogle(setUp, "alice", subject);

    // When it is linked to bob as well.
    const error = await assertThrowsErrorAsync(async () => {
      await linkGoogle(setUp, "bob", subject);
    });

    // Then it is refused, since one subject signs in as one user.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "already linked to user alice");
  });

  it("refuses a second identity from one provider", async () => {
    // Given a user with a Google subject linked to it.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    await linkGoogle(setUp, "alice", faker.string.numeric(21));

    // When another Google subject is linked to the same user.
    const error = await assertThrowsErrorAsync(async () => {
      await linkGoogle(setUp, "alice", faker.string.numeric(21));
    });

    // Then it is refused, as Cognito links one identity per provider.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "one identity per provider");
  });

  it("refuses a sixth linked identity", async () => {
    // Given a user with five identities linked, one from each of five SAML
    // providers, and a Google provider besides.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    await Promise.all(
      [1, 2, 3, 4, 5].map(async (index) => {
        const providerName = `Corp${String(index)}`;
        await setUp.cognito.createIdentityProvider(
          new CreateIdentityProviderCommand({
            UserPoolId: setUp.userPoolId,
            ProviderName: providerName,
            ProviderType: "SAML",
            ProviderDetails: {
              MetadataURL: "https://idp.example.com/metadata",
            },
          }),
        );
        await setUp.cognito.adminLinkProviderForUser(
          new AdminLinkProviderForUserCommand({
            UserPoolId: setUp.userPoolId,
            DestinationUser: {
              ProviderName: "Cognito",
              ProviderAttributeValue: "alice",
            },
            SourceUser: {
              ProviderName: providerName,
              ProviderAttributeName: "Cognito_Subject",
              ProviderAttributeValue: faker.internet.email(),
            },
          }),
        );
      }),
    );

    // When a Google subject is linked as a sixth.
    const error = await assertThrowsErrorAsync(async () => {
      await linkGoogle(setUp, "alice", faker.string.numeric(21));
    });

    // Then the limit is exceeded.
    assertIdentical(error.name, "LimitExceededException");
  });

  it.each([
    [
      { ProviderName: "Cognito", ProviderAttributeValue: "bob" },
      "external provider",
    ],
    [
      {
        ProviderName: "Facebook",
        ProviderAttributeName: "Cognito_Subject",
        ProviderAttributeValue: "1",
      },
      "Facebook does not exist",
    ],
    [
      {
        ProviderName: "Google",
        ProviderAttributeName: "email",
        ProviderAttributeValue: "1",
      },
      "must be Cognito_Subject",
    ],
    [
      { ProviderName: "Google", ProviderAttributeName: "Cognito_Subject" },
      "requires SourceUser.ProviderAttributeValue",
    ],
    [{ ProviderAttributeValue: "1" }, "requires SourceUser.ProviderName"],
  ])("refuses the source user %o", async (sourceUser, reason) => {
    // Given a user of the pool's own.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);

    // When a source the operation does not take is linked to it.
    const error = await assertThrowsErrorAsync(async () => {
      await setUp.cognito.adminLinkProviderForUser(
        new AdminLinkProviderForUserCommand({
          UserPoolId: setUp.userPoolId,
          DestinationUser: {
            ProviderName: "Cognito",
            ProviderAttributeValue: "alice",
          },
          SourceUser: sourceUser,
        }),
      );
    });

    // Then it is refused, saying why.
    assertStringIncludes(error.message, reason);
  });

  it("refuses linking a SAML identity by a mapped attribute as not simulated", async () => {
    // Given a user of the pool's own and a SAML provider.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    await setUp.cognito.createIdentityProvider(
      new CreateIdentityProviderCommand({
        UserPoolId: setUp.userPoolId,
        ProviderName: "Corp",
        ProviderType: "SAML",
        ProviderDetails: { MetadataURL: "https://idp.example.com/metadata" },
      }),
    );

    // When a SAML identity is linked by its email claim.
    const error = await assertThrowsErrorAsync(async () => {
      await setUp.cognito.adminLinkProviderForUser(
        new AdminLinkProviderForUserCommand({
          UserPoolId: setUp.userPoolId,
          DestinationUser: {
            ProviderName: "Cognito",
            ProviderAttributeValue: "alice",
          },
          SourceUser: {
            ProviderName: "Corp",
            ProviderAttributeName: "email",
            ProviderAttributeValue: faker.internet.email(),
          },
        }),
      );
    });

    // Then it is refused by name rather than linked by the subject instead.
    assertStringIncludes(
      error.message,
      "ProviderAttributeName email is not simulated",
    );
  });

  it("refuses a request naming no destination", async () => {
    // Given a pool with a Google provider.
    const setUp = await simCognitoHosted();

    // When a link names no destination user.
    const error = await assertThrowsErrorAsync(async () => {
      await setUp.cognito.adminLinkProviderForUser(
        new AdminLinkProviderForUserCommand({
          UserPoolId: setUp.userPoolId,
          DestinationUser: undefined,
          SourceUser: {
            ProviderName: "Google",
            ProviderAttributeName: "Cognito_Subject",
            ProviderAttributeValue: faker.string.numeric(21),
          },
        }),
      );
    });

    // Then it is refused.
    assertStringIncludes(
      error.message,
      "requires DestinationUser.ProviderName",
    );
  });
});
