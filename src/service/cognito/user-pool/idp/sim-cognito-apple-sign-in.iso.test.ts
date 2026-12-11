import { CreateIdentityProviderCommand } from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectMatches,
  assertResponseStatus,
  assertStringIncludes,
  assertStringNotIncludes,
  describeResponse,
} from "@kensio/smartass";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { describe, it } from "vitest";

import { DEFAULT_SIM_AWS_ACCOUNT_ID } from "../../../aws/sim-aws-account.js";
import {
  simCognitoCallbackUrl,
  simCognitoHosted,
  type SimCognitoHostedSetUp,
  type SimCognitoHostedSetUpOptions,
} from "../../../../../test/cognito/federation-fixture.js";
import {
  simCognitoAppleProviderDetails,
  simCognitoSignedInAtApple,
} from "../../../../../test/cognito/apple-provider-fixture.js";
import {
  simCognitoAuthorizeParameters,
  simCognitoGetPage,
  simCognitoPostForm,
  simCognitoRedirectedTo,
} from "../../../../../test/cognito/managed-login-fixture.js";
import { recordingTriggerHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";
import { triggerFunctionArnIn } from "../../../../../test/cognito/trigger-fixture.js";

/**
 * The claims Cognito reads from Apple, mapped the way the AWS guide for Sign
 * in with Apple maps them. Apple's own claim names for the name are
 * `firstName` and `lastName`.
 */
const appleAttributeMapping = {
  email: "email",
  email_verified: "email_verified",
  given_name: "firstName",
  family_name: "lastName",
};

/**
 * A subject in the shape Apple issues them, a team-scoped id with dots in it.
 */
const appleSubject = "001234.0a1b2c3d4e5f60718293a4b5c6d7e8f9.1234";

/**
 * The address Apple hands over when the user chooses Hide My Email.
 */
const relayAddress = "a1b2c3d4e5@privaterelay.appleid.com";

/**
 * A pool with a hosted domain whose app client offers its own users, Google
 * and Sign in with Apple.
 */
async function appleHosted(
  options: SimCognitoHostedSetUpOptions = {},
): Promise<SimCognitoHostedSetUp> {
  return await simCognitoHosted({
    identityProviders: ["COGNITO", "Google", "SignInWithApple"],
    appleAttributeMapping,
    ...options,
  });
}

/**
 * The parameters a browser following the Apple button arrives on.
 */
function appleParameters(setUp: SimCognitoHostedSetUp): Record<string, string> {
  return {
    ...simCognitoAuthorizeParameters(setUp),
    identity_provider: "SignInWithApple",
  };
}

/**
 * Sign in through the Apple provider and exchange the code for an id token's
 * verified claims.
 */
async function appleIdTokenClaims(
  setUp: SimCognitoHostedSetUp,
): Promise<Record<string, unknown>> {
  const pool = setUp.cognito.userPool(setUp.userPoolId);
  const redirect = await setUp.cognito.hostedAuthorize(
    pool,
    appleParameters(setUp),
  );
  const code = new URL(redirect.location).searchParams.get("code");
  assertNonNullable(code);

  const tokens = await setUp.cognito.hostedToken(pool, {
    grant_type: "authorization_code",
    client_id: setUp.clientId,
    code,
    redirect_uri: simCognitoCallbackUrl,
  });

  const verifier = CognitoJwtVerifier.create({
    userPoolId: setUp.userPoolId,
    tokenUse: "id",
    clientId: setUp.clientId,
  });
  verifier.cacheJwks(pool.jwks());
  assertNonNullable(tokens.id_token);

  return await verifier.verify(tokens.id_token);
}

describe("Sign in with Apple at a sim Cognito hosted domain", () => {
  it("offers Apple on the sign-in page of a client that supports it", async () => {
    // Given an app client listing SignInWithApple among its providers.
    const setUp = await appleHosted();

    // When the sign-in page is served.
    const response = await simCognitoGetPage(
      setUp,
      "/oauth2/authorize",
      simCognitoAuthorizeParameters(setUp),
    );

    // Then it carries a link to the Apple provider, named the way a person
    // reads it rather than by the provider type.
    const page = await response.text();
    assertStringIncludes(page, "Sign in with Apple");
    assertStringIncludes(page, "identity_provider=SignInWithApple");
    assertStringNotIncludes(page, "Sign in with SignInWithApple");
  });

  it("leaves Apple off the page of a client that does not support it", async () => {
    // Given a pool with an Apple provider, and an app client offering Google
    // and its own users only.
    const setUp = await appleHosted({
      identityProviders: ["COGNITO", "Google"],
    });

    // When the sign-in page is served.
    const response = await simCognitoGetPage(
      setUp,
      "/oauth2/authorize",
      simCognitoAuthorizeParameters(setUp),
    );

    // Then there is no Apple link, because the authorize request it would
    // make is one the endpoint refuses.
    assertStringNotIncludes(await response.text(), "Sign in with Apple");
  });

  it("names providers that share a brand by their own names", async () => {
    // Given a pool with a second Apple provider under another name, offered
    // beside the first.
    const setUp = await appleHosted({
      identityProviders: ["COGNITO", "SignInWithApple", "AppleWork"],
    });
    await setUp.cognito.createIdentityProvider(
      new CreateIdentityProviderCommand({
        UserPoolId: setUp.userPoolId,
        ProviderName: "AppleWork",
        ProviderType: "SignInWithApple",
        ProviderDetails: { ...simCognitoAppleProviderDetails },
      }),
    );

    // When the sign-in page is served.
    const response = await simCognitoGetPage(
      setUp,
      "/oauth2/authorize",
      simCognitoAuthorizeParameters(setUp),
    );

    // Then each link names its own provider, so the two read differently.
    const page = await response.text();
    assertStringIncludes(page, "Sign in with SignInWithApple");
    assertStringIncludes(page, "Sign in with AppleWork");
    assertStringNotIncludes(page, "Sign in with Apple<");
  });

  it("stands in for Apple and signs in the user the page is posted with", async () => {
    // Given an Apple provider nobody is signed in at.
    const setUp = await appleHosted();

    // When the browser follows the Apple link.
    const response = await simCognitoGetPage(
      setUp,
      "/oauth2/authorize",
      appleParameters(setUp),
    );

    // Then it reaches a page standing in for Apple's, asking for the claims
    // the mapping reads.
    assertResponseStatus(response, 200, await describeResponse(response));
    const page = await response.text();
    assertStringIncludes(page, "Simulated Apple sign-in");
    assertStringIncludes(page, 'value="simulated-apple-subject"');
    assertStringIncludes(page, 'name="claim_firstName"');

    // And posting it with a relay address, as Hide My Email does, comes back
    // to the callback with a code for a user holding that address.
    const posted = await simCognitoPostForm(setUp, "/oauth2/authorize", {
      ...appleParameters(setUp),
      subject: appleSubject,
      claim_email: relayAddress,
      claim_email_verified: "true",
      claim_firstName: "Sam",
      claim_lastName: "Lee",
    });
    assertResponseStatus(posted, 302, await describeResponse(posted));
    assertNonNullable(simCognitoRedirectedTo(posted).searchParams.get("code"));

    const user = setUp.cognito
      .userPool(setUp.userPoolId)
      .requireUser(`SignInWithApple_${appleSubject}` as never);
    assertIdentical(user.attributeValues.get("email"), relayAddress);
    assertIdentical(user.status.value, "EXTERNAL_PROVIDER");
  });

  it("issues tokens for the SignInWithApple_ user the pool creates", async () => {
    // Given a user signed in at Apple with the email Apple shares.
    const setUp = await appleHosted();
    simCognitoSignedInAtApple(setUp, appleSubject, {
      email: "sam@example.com",
      email_verified: "true",
      firstName: "Sam",
    });

    // When the code flow runs through the Apple provider.
    const claims = await appleIdTokenClaims(setUp);

    // Then the id token names the federated user, carries the mapped claims,
    // and records Apple as the identity it came from.
    assertIdentical(
      claims["cognito:username"],
      `SignInWithApple_${appleSubject}`,
    );
    assertIdentical(claims["email"], "sam@example.com");
    assertIdentical(claims["given_name"], "Sam");
    assertObjectMatches(claims["identities"], [
      {
        userId: appleSubject,
        providerName: "SignInWithApple",
        providerType: "SignInWithApple",
        issuer: null,
        primary: "true",
      },
    ]);
  });

  it("keeps the name from the first sign-in when Apple leaves it out later", async () => {
    // Given a user whose first sign-in carried the name, which Apple sends
    // only that once.
    const setUp = await appleHosted();
    simCognitoSignedInAtApple(setUp, appleSubject, {
      email: relayAddress,
      firstName: "Sam",
      lastName: "Lee",
    });
    await appleIdTokenClaims(setUp);

    // When the same subject signs in again without the name.
    simCognitoSignedInAtApple(setUp, appleSubject, { email: relayAddress });
    const claims = await appleIdTokenClaims(setUp);

    // Then the name captured the first time is still on the user, because a
    // mapped claim the provider did not send is left alone.
    assertIdentical(claims["given_name"], "Sam");
    assertIdentical(claims["family_name"], "Lee");
    assertArrayLength(setUp.cognito.userPool(setUp.userPoolId).users, 1);
  });

  it("runs PreSignUp under the external provider source", async () => {
    // Given a pool whose PreSignUp trigger records what it is given.
    const events: unknown[] = [];
    const setUp = await appleHosted({
      triggers: {
        PreSignUp: triggerFunctionArnIn(
          "eu-west-2",
          DEFAULT_SIM_AWS_ACCOUNT_ID,
        ),
      },
      handler: recordingTriggerHandler(events),
    });
    simCognitoSignedInAtApple(setUp, appleSubject, { email: relayAddress });

    // When the subject signs in through Apple for the first time.
    await appleIdTokenClaims(setUp);

    // Then the handler sees the federated username and the source a handler
    // checks before linking the user to an existing account.
    assertObjectMatches(events[0], {
      triggerSource: "PreSignUp_ExternalProvider",
      userName: `SignInWithApple_${appleSubject}`,
      request: { userAttributes: { email: relayAddress } },
    });
  });
});
