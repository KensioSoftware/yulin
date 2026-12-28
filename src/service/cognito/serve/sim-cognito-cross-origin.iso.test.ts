import { assertFalse, assertIdentical, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";

import { simCognitoHosted } from "../../../../test/cognito/federation-fixture.js";
import {
  simCognitoHostedPost,
  simCognitoHostedSignIn,
  simCognitoUserInfo,
} from "../../../../test/cognito/hosted-session-fixture.js";

describe("The endpoints of a sim Cognito domain a browser can read", () => {
  function allowedOrigin(response: Response): string | null {
    return response.headers.get("access-control-allow-origin");
  }

  it("lets a page on any origin read the answers", async () => {
    // Given a session at a public app client.
    const setUp = await simCognitoHosted();
    const tokens = await simCognitoHostedSignIn(setUp, "openid");

    // When a page reads its user, renews it and ends it.
    const userInfo = await simCognitoUserInfo(setUp, tokens.access_token);
    const renewed = await simCognitoHostedPost(setUp, "/oauth2/token", {
      grant_type: "refresh_token",
      client_id: setUp.clientId,
      refresh_token: tokens.refresh_token,
    });
    const revoked = await simCognitoHostedPost(setUp, "/oauth2/revoke", {
      client_id: setUp.clientId,
      token: tokens.refresh_token,
    });

    // Then each answer is open to any origin.
    for (const response of [userInfo, renewed, revoked]) {
      assertTrue(response.ok);
      assertIdentical(allowedOrigin(response), "*");
    }
  });

  it("lets a page on any origin read why it was refused", async () => {
    // Given a pool with a domain.
    const setUp = await simCognitoHosted();

    // When a page leaves out what each endpoint needs.
    const userInfo = await simCognitoUserInfo(setUp);
    const token = await simCognitoHostedPost(setUp, "/oauth2/token", {});
    const revoke = await simCognitoHostedPost(setUp, "/oauth2/revoke", {});

    // Then each refusal is open to any origin.
    for (const response of [userInfo, token, revoke]) {
      assertFalse(response.ok);
      assertIdentical(allowedOrigin(response), "*");
    }
  });
});
