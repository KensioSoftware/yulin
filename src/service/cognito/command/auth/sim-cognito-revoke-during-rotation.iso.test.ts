import {
  GetTokensFromRefreshTokenCommand,
  RevokeTokenCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { assertArrayEmpty } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { simCognitoRefreshableSessionFactory } from "../../user-pool/auth/sim-cognito-refreshable-session.factory.js";

describe("sim Cognito RevokeToken during a rotating refresh", () => {
  /**
   * How many turns of the microtask queue a refresh is given before the
   * revocation starts. A refresh with no trigger is over well within these.
   */
  const turns = Array.from({ length: 40 }, (_, turn) => turn);

  /**
   * Revoke a session some way into its refresh, and say whether the session
   * can still be renewed afterwards. A refused renewal answers with no token.
   */
  async function survivesRevocationAfter(turn: number): Promise<boolean> {
    const simAws = new SimAws();
    const cognito = simAws.cognitoIdentityProvider();
    const session = await simCognitoRefreshableSessionFactory.make(
      {
        explicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH"],
        refreshTokenRotation: {
          Feature: "ENABLED",
          RetryGracePeriodSeconds: 0,
        },
      },
      simAws,
    );
    const renew = async (token: string): Promise<string | undefined> => {
      try {
        const renewed = await cognito.getTokensFromRefreshToken(
          new GetTokensFromRefreshTokenCommand({
            ClientId: session.clientId,
            RefreshToken: token,
          }),
        );

        return renewed.AuthenticationResult?.RefreshToken;
      } catch {
        return undefined;
      }
    };
    const renewing = renew(session.refreshToken);

    for (let waited = 0; waited < turn; waited += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one turn at a time
      await Promise.resolve();
    }

    await cognito.revokeToken(
      new RevokeTokenCommand({
        ClientId: session.clientId,
        Token: session.refreshToken,
      }),
    );

    const replacement = await renewing;

    return (
      replacement !== undefined && (await renew(replacement)) !== undefined
    );
  }

  it("ends the session at whatever point the revocation lands", async () => {
    // Given a session being refreshed, once for each point in the refresh.
    // When it is revoked at that point.
    const survived = await Promise.all(turns.map(survivesRevocationAfter));

    // Then no replacement refresh token outlives the revocation.
    assertArrayEmpty(survived.filter(Boolean));
  });
});
