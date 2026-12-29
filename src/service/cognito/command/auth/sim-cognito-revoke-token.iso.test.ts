import {
  AdminInitiateAuthCommand,
  AdminSetUserPasswordCommand,
  type AuthenticationResultType,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  type CreateUserPoolClientCommandInput,
  DescribeUserPoolClientCommand,
  GetTokensFromRefreshTokenCommand,
  GetUserCommand,
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  InitiateAuthCommand,
  RevokeTokenCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertFalse,
  assertIdentical,
  assertNonNullable,
  assertThrowsErrorAsync,
  assertTrue,
  assertTypeString,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  makeTriggerPool,
  makeTriggerUser,
  triggerFunctionArn,
  type SimCognitoTriggerPool,
} from "../../../../../test/cognito/trigger-fixture.js";
import { signInToTriggerPool } from "../../../../../test/cognito/trigger-token-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCognitoIdentityProvider } from "../../sim-cognito-identity-provider.js";

describe("sim Cognito RevokeToken", () => {
  interface SetUp {
    readonly cognito: SimCognitoIdentityProvider;
    readonly userPoolId: string;
    readonly username: string;
    readonly password: string;
    readonly clientId: string;
    readonly clientSecret: string | undefined;
  }

  async function poolWithUser(
    client: Partial<CreateUserPoolClientCommandInput> = {},
  ): Promise<SetUp> {
    const cognito = new SimAws().cognitoIdentityProvider();
    const pool = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: "users" }),
    );
    const userPoolId = pool.UserPool?.Id;

    assertNonNullable(userPoolId);

    const created = await cognito.createUserPoolClient(
      new CreateUserPoolClientCommand({
        UserPoolId: userPoolId,
        ClientName: "web",
        ExplicitAuthFlows: ["ALLOW_ADMIN_USER_PASSWORD_AUTH"],
        ...client,
      }),
    );
    const clientId = created.UserPoolClient?.ClientId;

    assertNonNullable(clientId);

    const username = faker.internet.username();
    const password = "Sup3rSecret!";

    await cognito.adminCreateUser(
      new AdminCreateUserCommand({
        UserPoolId: userPoolId,
        Username: username,
      }),
    );
    await cognito.adminSetUserPassword(
      new AdminSetUserPasswordCommand({
        UserPoolId: userPoolId,
        Username: username,
        Password: password,
        Permanent: true,
      }),
    );

    return {
      cognito,
      userPoolId,
      username,
      password,
      clientId,
      clientSecret: created.UserPoolClient?.ClientSecret,
    };
  }

  async function signIn(setUp: SetUp): Promise<AuthenticationResultType> {
    const answer = await setUp.cognito.adminInitiateAuth(
      new AdminInitiateAuthCommand({
        UserPoolId: setUp.userPoolId,
        ClientId: setUp.clientId,
        AuthFlow: "ADMIN_USER_PASSWORD_AUTH",
        AuthParameters: { USERNAME: setUp.username, PASSWORD: setUp.password },
      }),
    );

    assertNonNullable(answer.AuthenticationResult);

    return answer.AuthenticationResult;
  }

  async function renew(
    setUp: SetUp,
    refreshToken: string | undefined,
  ): Promise<AuthenticationResultType> {
    const renewed = await setUp.cognito.getTokensFromRefreshToken(
      new GetTokensFromRefreshTokenCommand({
        ClientId: setUp.clientId,
        RefreshToken: refreshToken,
      }),
    );

    assertNonNullable(renewed.AuthenticationResult);

    return renewed.AuthenticationResult;
  }

  async function revoke(
    setUp: SetUp,
    token: string | undefined,
    secret?: string,
  ): Promise<void> {
    await setUp.cognito.revokeToken(
      new RevokeTokenCommand({
        ClientId: setUp.clientId,
        Token: token,
        ClientSecret: secret,
      }),
    );
  }

  async function revokeError(
    setUp: SetUp,
    token: string | undefined,
    secret?: string,
  ): Promise<string> {
    const error = await assertThrowsErrorAsync(async () => {
      await revoke(setUp, token, secret);
    });

    return error.name;
  }

  async function getUser(
    setUp: SetUp,
    tokens: AuthenticationResultType,
  ): Promise<string | undefined> {
    const user = await setUp.cognito.getUser(
      new GetUserCommand({ AccessToken: tokens.AccessToken }),
    );

    return user.Username;
  }

  function claims(token: string | undefined): Record<string, unknown> {
    const payload = token?.split(".", 2)[1] ?? "";

    return JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Record<string, unknown>;
  }

  it("ends the session a refresh token belongs to", async () => {
    // Given a user signed in on two devices, one of which has been renewed.
    const setUp = await poolWithUser();
    const phone = await signIn(setUp);
    const renewed = await renew(setUp, phone.RefreshToken);
    const laptop = await signIn(setUp);

    // When the phone's session is revoked.
    await revoke(setUp, phone.RefreshToken);

    // Then its refresh token and both of its access tokens stop working.
    const refused = await assertThrowsErrorAsync(async () => {
      await renew(setUp, phone.RefreshToken);
    });
    const outcomes = await Promise.all(
      [phone, renewed].map(async (tokens) =>
        assertThrowsErrorAsync(async () => {
          await getUser(setUp, tokens);
        }),
      ),
    );

    assertIdentical(refused.message, "Refresh Token has been revoked.");
    assertTrue(
      outcomes.every(
        ({ message }) => message === "Access Token has been revoked.",
      ),
    );

    // And the laptop stays signed in.
    assertIdentical(await getUser(setUp, laptop), setUp.username);
  });

  it("cuts short the grace period of a rotated refresh token", async () => {
    // Given a rotated session whose first refresh token still has its grace
    // period to run.
    const setUp = await poolWithUser({
      RefreshTokenRotation: { Feature: "ENABLED", RetryGracePeriodSeconds: 60 },
    });
    const first = await signIn(setUp);
    const second = await renew(setUp, first.RefreshToken);

    // When the session is revoked by its current refresh token.
    await revoke(setUp, second.RefreshToken);

    // Then the first one is refused as well.
    const error = await assertThrowsErrorAsync(async () => {
      await renew(setUp, first.RefreshToken);
    });

    assertIdentical(error.message, "Refresh Token has been revoked.");
  });

  it("carries the ids of a revocable session in its tokens", async () => {
    // Given a session that has been renewed.
    const setUp = await poolWithUser();
    const signedIn = await signIn(setUp);
    const renewed = await renew(setUp, signedIn.RefreshToken);

    // Then every token carries the origin_jti of the sign-in, and its own jti.
    const origin = claims(signedIn.AccessToken)["origin_jti"];

    assertTypeString(origin);
    assertIdentical(claims(signedIn.IdToken)["origin_jti"], origin);
    assertIdentical(claims(renewed.AccessToken)["origin_jti"], origin);
    assertTypeString(claims(renewed.AccessToken)["jti"]);
  });

  it("refuses a client with token revocation turned off", async () => {
    // Given an app client that turned token revocation off.
    const setUp = await poolWithUser({ EnableTokenRevocation: false });
    const described = await setUp.cognito.describeUserPoolClient(
      new DescribeUserPoolClientCommand({
        UserPoolId: setUp.userPoolId,
        ClientId: setUp.clientId,
      }),
    );

    assertFalse(described.UserPoolClient?.EnableTokenRevocation);

    // When a session made through it is revoked.
    const signedIn = await signIn(setUp);
    const name = await revokeError(setUp, signedIn.RefreshToken);

    // Then that is refused, and its tokens carry neither id.
    assertIdentical(name, "UnsupportedOperationException");
    assertUndefined(claims(signedIn.AccessToken)["origin_jti"]);
    assertUndefined(claims(signedIn.AccessToken)["jti"]);
  });

  it("refuses an access token and a missing token", async () => {
    // Given a signed-in user.
    const setUp = await poolWithUser();
    const signedIn = await signIn(setUp);

    // When something other than a refresh token is revoked.
    // Then each is refused by the name real Cognito gives it.
    assertIdentical(
      await revokeError(setUp, signedIn.AccessToken),
      "UnsupportedTokenTypeException",
    );
    assertIdentical(await revokeError(setUp, ""), "InvalidParameterException");
  });

  it("asks a client with a secret for it", async () => {
    // Given an app client with a secret.
    const setUp = await poolWithUser({ GenerateSecret: true });

    // When a token is revoked with and without the secret.
    const token = faker.string.alphanumeric(64);

    // Then only the request carrying it is accepted, and a token the pool
    // never issued counts as revoked already.
    assertIdentical(await revokeError(setUp, token), "UnauthorizedException");
    await revoke(setUp, token, setUp.clientSecret);
  });

  it("refuses an app client no pool has", async () => {
    // Given a client id nothing was created with.
    const setUp = await poolWithUser();
    const unknown = { ...setUp, clientId: faker.string.alphanumeric(26) };

    // When a token is revoked through it.
    const name = await revokeError(unknown, faker.string.alphanumeric(64));

    // Then the request is unauthorized.
    assertIdentical(name, "UnauthorizedException");
  });

  it("ends the sessions of a user an administrator disables", async () => {
    // Given a signed-in user.
    const setUp = await poolWithUser();
    const signedIn = await signIn(setUp);
    const named = { UserPoolId: setUp.userPoolId, Username: setUp.username };

    // When an administrator disables the user and enables it again.
    await setUp.cognito.adminDisableUser(new AdminDisableUserCommand(named));
    await setUp.cognito.adminEnableUser(new AdminEnableUserCommand(named));

    // Then the tokens it held stay revoked.
    const error = await assertThrowsErrorAsync(async () => {
      await getUser(setUp, signedIn);
    });

    assertIdentical(error.message, "Access Token has been revoked.");
  });

  it("refuses a refresh its session was revoked during", async () => {
    // Given a pool whose token trigger is slow enough on a refresh for the
    // session to be revoked meanwhile.
    const revocation: { token?: string } = {};
    const pool: SimCognitoTriggerPool = await makeTriggerPool({
      triggers: { PreTokenGeneration: triggerFunctionArn },
      handler: async (event: unknown) => {
        if (revocation.token !== undefined) {
          await pool.cognito.revokeToken(
            new RevokeTokenCommand({
              ClientId: pool.clientId,
              Token: revocation.token,
            }),
          );
        }

        return event;
      },
    });

    await makeTriggerUser(pool);

    const { refreshToken } = await signInToTriggerPool(pool);

    revocation.token = refreshToken;

    // When the session is refreshed.
    const error = await assertThrowsErrorAsync(async () => {
      await pool.cognito.initiateAuth(
        new InitiateAuthCommand({
          ClientId: pool.clientId,
          AuthFlow: "REFRESH_TOKEN_AUTH",
          AuthParameters: { REFRESH_TOKEN: refreshToken },
        }),
      );
    });

    // Then no tokens come back for the revoked session.
    assertIdentical(error.message, "Refresh Token has been revoked.");
  });
});
