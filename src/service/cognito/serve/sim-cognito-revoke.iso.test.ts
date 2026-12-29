import { UpdateUserPoolClientCommand } from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simCognitoHosted } from "../../../../test/cognito/federation-fixture.js";
import {
  simCognitoHostedPost,
  simCognitoHostedSignIn,
  simCognitoOAuthErrorIn,
  simCognitoUserInfo,
} from "../../../../test/cognito/hosted-session-fixture.js";

describe("The revoke endpoint of a sim Cognito domain", () => {
  it("revokes a session for a client that authenticates", async () => {
    // Given a session at an app client with a secret.
    const setUp = await simCognitoHosted({ generateSecret: true });
    const tokens = await simCognitoHostedSignIn(setUp, "openid");
    const credentials = `${setUp.clientId}:${String(setUp.clientSecret)}`;
    const token = tokens.refresh_token;

    // When it is revoked without the secret, and then with it.
    const refused = await simCognitoHostedPost(setUp, "/oauth2/revoke", {
      token,
      client_id: setUp.clientId,
    });
    const revoked = await simCognitoHostedPost(
      setUp,
      "/oauth2/revoke",
      { token },
      {
        authorization: `Basic ${Buffer.from(credentials).toString("base64")}`,
      },
    );

    // Then the second request succeeds with an empty body.
    assertResponseStatus(refused, 401, await describeResponse(refused));
    assertIdentical(await simCognitoOAuthErrorIn(refused), "invalid_client");
    assertResponseStatus(revoked, 200, await describeResponse(revoked));
    assertIdentical(await revoked.text(), "");

    // And the session's access token stops working.
    const response = await simCognitoUserInfo(setUp, tokens.access_token);

    assertResponseStatus(response, 401, await describeResponse(response));
  });

  it("refuses to revoke what is not a refresh token", async () => {
    // Given a session at a public app client.
    const setUp = await simCognitoHosted();
    const tokens = await simCognitoHostedSignIn(setUp, "openid");
    const client = { client_id: setUp.clientId };

    // When an access token, no token and an unknown token are revoked.
    const accessToken = await simCognitoHostedPost(setUp, "/oauth2/revoke", {
      ...client,
      token: tokens.access_token,
    });
    const missing = await simCognitoHostedPost(setUp, "/oauth2/revoke", client);
    const unknown = await simCognitoHostedPost(setUp, "/oauth2/revoke", {
      ...client,
      token: faker.string.alphanumeric(64),
    });

    // Then the first two are refused, and the unknown one needs no revoking.
    assertResponseStatus(accessToken, 400, await describeResponse(accessToken));
    assertIdentical(
      await simCognitoOAuthErrorIn(accessToken),
      "unsupported_token_type",
    );
    assertResponseStatus(missing, 400, await describeResponse(missing));
    assertIdentical(await simCognitoOAuthErrorIn(missing), "invalid_request");
    assertResponseStatus(unknown, 200, await describeResponse(unknown));
  });

  it("refuses to revoke for a client with revocation turned off", async () => {
    // Given a session made before the app client turned token revocation off.
    const setUp = await simCognitoHosted();
    const tokens = await simCognitoHostedSignIn(setUp, "openid");
    await setUp.cognito.updateUserPoolClient(
      new UpdateUserPoolClientCommand({
        UserPoolId: setUp.userPoolId,
        ClientId: setUp.clientId,
        ClientName: "web",
        EnableTokenRevocation: false,
      }),
    );

    // When the session is revoked.
    const response = await simCognitoHostedPost(setUp, "/oauth2/revoke", {
      client_id: setUp.clientId,
      token: tokens.refresh_token,
    });

    // Then the request is refused.
    assertResponseStatus(response, 400, await describeResponse(response));
    assertIdentical(await simCognitoOAuthErrorIn(response), "invalid_request");
  });
});
