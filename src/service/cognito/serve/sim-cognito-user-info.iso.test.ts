import { AdminInitiateAuthCommand } from "@aws-sdk/client-cognito-identity-provider";
import {
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCognitoHosted,
  simCognitoLocalPassword,
  simCognitoLocalUser,
  simCognitoLocalUsername,
  type SimCognitoHostedSetUp,
} from "../../../../test/cognito/federation-fixture.js";
import {
  simCognitoHostedSignIn,
  simCognitoOAuthErrorIn,
  simCognitoUserInfo,
} from "../../../../test/cognito/hosted-session-fixture.js";

describe("The userInfo endpoint of a sim Cognito domain", () => {
  async function attributeNames(
    setUp: SimCognitoHostedSetUp,
    scope: string,
  ): Promise<string> {
    const tokens = await simCognitoHostedSignIn(setUp, scope);
    const response = await simCognitoUserInfo(setUp, tokens.access_token);

    assertResponseStatus(response, 200, await describeResponse(response));

    return Object.keys((await response.json()) as object)
      .toSorted((left, right) => left.localeCompare(right))
      .join(" ");
  }

  it("returns the attributes an access token's scopes reach", async () => {
    // Given a federated user with an email, a given name and a custom attribute.
    const setUp = await simCognitoHosted({
      scopes: ["openid", "email", "phone", "profile"],
      schema: [{ Name: "plan", AttributeDataType: "String", Mutable: true }],
      attributeMapping: {
        email: "email",
        given_name: "email",
        "custom:plan": "email",
      },
    });

    // When userInfo is read with each scope beside openid.
    const names = {
      openid: await attributeNames(setUp, "openid"),
      email: await attributeNames(setUp, "openid email"),
      phone: await attributeNames(setUp, "openid phone"),
      profile: await attributeNames(setUp, "openid profile"),
    };

    // Then openid alone returns everything, the identities
    // included, and another scope narrows it.
    assertObjectEquals(names, {
      openid: "custom:plan email given_name identities sub username",
      email: "email sub username",
      phone: "sub username",
      profile: "custom:plan given_name sub username",
    });
  });

  it("refuses userInfo without a token it can use", async () => {
    // Given a token from an API sign-in, which carries no openid scope.
    const setUp = await simCognitoHosted();
    await simCognitoLocalUser(setUp);
    const signedIn = await setUp.cognito.adminInitiateAuth(
      new AdminInitiateAuthCommand({
        UserPoolId: setUp.userPoolId,
        ClientId: setUp.clientId,
        AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
        AuthParameters: {
          USERNAME: simCognitoLocalUsername,
          PASSWORD: simCognitoLocalPassword,
        },
      }),
    );
    const apiToken = signedIn.AuthenticationResult?.AccessToken;

    assertNonNullable(apiToken);

    // When userInfo is read with it, and with no token.
    const refused = await simCognitoUserInfo(setUp, apiToken);
    const missing = await simCognitoUserInfo(setUp);

    // Then both are refused, and the header says why.
    assertResponseStatus(refused, 401, await describeResponse(refused));
    assertStringIncludes(
      refused.headers.get("www-authenticate") ?? "",
      'error="invalid_token"',
    );
    assertResponseStatus(missing, 400, await describeResponse(missing));
    assertIdentical(
      missing.headers.get("www-authenticate"),
      'error="invalid_request", ' +
        'error_description="Bad OAuth2 request at UserInfo Endpoint"',
    );
  });

  it("refuses userInfo once the access token has expired", async () => {
    // Given a hosted sign-in.
    const setUp = await simCognitoHosted();
    const tokens = await simCognitoHostedSignIn(setUp, "openid");

    // When its access token runs out.
    await setUp.simAws.clock().advanceBy({ hours: 1 });
    const response = await simCognitoUserInfo(setUp, tokens.access_token);

    // Then userInfo refuses it.
    assertResponseStatus(response, 401, await describeResponse(response));
    assertIdentical(await simCognitoOAuthErrorIn(response), "invalid_token");
  });
});
