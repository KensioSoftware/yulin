import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertTypeString,
  assertFalse,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import {
  simCognitoCallbackUrl,
  simCognitoDomainHost,
  simCognitoHosted,
  simCognitoSignedInAtGoogle,
  type SimCognitoHostedSetUp,
} from "../../../../test/cognito/federation-fixture.js";
import { triggerTokenClaims } from "../../../../test/cognito/trigger-token-fixture.js";

describe("The implicit grant at a sim Cognito authorize endpoint", () => {
  /**
   * Sign in at Google with the implicit grant, and read the callback URL the
   * browser is sent to.
   */
  async function implicitCallback(
    setUp: SimCognitoHostedSetUp,
    extra: Record<string, string> = {},
  ): Promise<URL> {
    simCognitoSignedInAtGoogle(setUp, "google-subject-1", {
      email: "someone@example.com",
    });
    const parameters = new URLSearchParams({
      response_type: "token",
      client_id: setUp.clientId,
      redirect_uri: simCognitoCallbackUrl,
      identity_provider: "Google",
      ...extra,
    });
    const response = await new SimAwsHttp({ simAws: setUp.simAws }).fetch(
      `https://${simCognitoDomainHost}/oauth2/authorize?${parameters.toString()}`,
    );
    assertResponseStatus(response, 302, await describeResponse(response));
    const location = response.headers.get("location");
    assertNonNullable(location);

    return new URL(location);
  }

  it("sends the browser back with the tokens in the fragment", async () => {
    // Given an app client allowed the implicit grant.
    const setUp = await simCognitoHosted({ oauthFlows: ["implicit"] });

    // When a user signs in with it.
    const callback = await implicitCallback(setUp, {
      state: "csrf-token",
      nonce: "replay-guard",
    });

    // Then the tokens are after the `#`, and the query carries nothing.
    assertIdentical(callback.search, "");
    const fragment = new URLSearchParams(callback.hash.slice(1));
    assertIdentical(fragment.get("token_type"), "Bearer");
    assertIdentical(fragment.get("expires_in"), "3600");
    assertIdentical(fragment.get("state"), "csrf-token");
    assertFalse(fragment.has("refresh_token"));

    // And they are the signed-in user's.
    const idToken = triggerTokenClaims(fragment.get("id_token") ?? "");
    assertIdentical(idToken["email"], "someone@example.com");
    assertIdentical(idToken["nonce"], "replay-guard");
    const accessToken = triggerTokenClaims(fragment.get("access_token") ?? "");
    assertIdentical(accessToken["scope"], "openid email");
    assertIdentical(accessToken["sub"], idToken["sub"]);

    // And the two belong to one session.
    assertTypeString(accessToken["origin_jti"]);
    assertIdentical(accessToken["origin_jti"], idToken["origin_jti"]);
  });

  it("leaves the id token out of a grant without the openid scope", async () => {
    // Given an app client that can grant a custom scope.
    const setUp = await simCognitoHosted({
      oauthFlows: ["implicit"],
      resourceServers: { orders: ["read"] },
      scopes: ["openid", "orders/read"],
    });

    // When a user signs in for that scope alone.
    const callback = await implicitCallback(setUp, { scope: "orders/read" });

    // Then the browser gets an access token alone.
    const fragment = new URLSearchParams(callback.hash.slice(1));
    assertArrayEquals(
      fragment
        .keys()
        .toArray()
        .toSorted((one, other) => one.localeCompare(other)),
      ["access_token", "expires_in", "token_type"],
    );
    const claims = triggerTokenClaims(fragment.get("access_token") ?? "");
    assertIdentical(claims["scope"], "orders/read");
  });
});
