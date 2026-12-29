import {
  CognitoIdentityProviderClient,
  CreateResourceServerCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  GetClientTokenCommand,
  type CreateUserPoolClientCommandInput,
  type ExplicitAuthFlowsType,
  type GetClientTokenCommandInput,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { triggerTokenClaims } from "../../../../../test/cognito/trigger-token-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";

interface MachineClient {
  readonly simAws: SimAws;
  readonly ClientId: string;
  readonly Secret: string;
}

describe("sim Cognito GetClientToken", () => {
  /**
   * The SDK documents this flow and leaves it out of the type that lists the
   * flows.
   */
  const clientTokenFlow = "ALLOW_CLIENT_TOKEN_AUTH" as ExplicitAuthFlowsType;

  /**
   * An app client with a secret, in a pool whose `orders` API has two scopes
   * and with no domain.
   */
  async function machineClient(
    options: Partial<CreateUserPoolClientCommandInput> = {},
  ): Promise<MachineClient> {
    const simAws = new SimAws();
    const cognito = simAws.cognitoIdentityProvider();
    const pool = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: faker.word.noun() }),
    );
    const UserPoolId = pool.UserPool?.Id;
    await cognito.createResourceServer(
      new CreateResourceServerCommand({
        UserPoolId,
        Identifier: "orders",
        Name: "orders",
        Scopes: [
          { ScopeName: "read", ScopeDescription: "Read orders" },
          { ScopeName: "write", ScopeDescription: "Place orders" },
        ],
      }),
    );
    const created = await cognito.createUserPoolClient(
      new CreateUserPoolClientCommand({
        UserPoolId,
        ClientName: "worker",
        GenerateSecret: true,
        ExplicitAuthFlows: [clientTokenFlow],
        AllowedOAuthFlowsUserPoolClient: true,
        AllowedOAuthFlows: ["client_credentials"],
        AllowedOAuthScopes: ["orders/read"],
        ...options,
      }),
    );
    const { ClientId, ClientSecret } = created.UserPoolClient ?? {};
    assertNonNullable(ClientId);
    assertNonNullable(ClientSecret);

    return { simAws, ClientId, Secret: ClientSecret };
  }

  it("gives an application an access token without a domain", async () => {
    // Given an app client that allows the flow, and an intercepted SDK client.
    const { simAws, ClientId, Secret } = await machineClient();
    using simSdk = new SimSdk({ simAws });
    const client = new CognitoIdentityProviderClient({ region: "us-east-1" });
    simSdk.intercept(client);

    // When it exchanges its secret for a token.
    const { ClientAuthenticationResult: result } = await client.send(
      new GetClientTokenCommand({
        ClientId,
        Secret,
        Scopes: ["orders/read"],
      }),
    );

    // Then the token is the client's own, with the scope it asked for.
    assertIdentical(result?.TokenType, "Bearer");
    assertIdentical(result.ExpiresIn, 3600);
    assertNonNullable(result.AccessToken);
    const claims = triggerTokenClaims(result.AccessToken);
    assertIdentical(claims["sub"], ClientId);
    assertIdentical(claims["scope"], "orders/read");
  });

  it("refuses a request real Cognito would refuse", async () => {
    // Given an app client allowed one of its API's two scopes.
    const { simAws, ClientId, Secret } = await machineClient();
    const refused: readonly [
      Partial<GetClientTokenCommandInput>,
      string,
      string,
    ][] = [
      [
        { Secret: faker.string.alphanumeric(51) },
        "NotAuthorizedException",
        "Unable to verify secret",
      ],
      [
        { Scopes: ["orders/write"] },
        "NotAuthorizedException",
        "not allowed the scope orders/write",
      ],
      [
        { Scopes: ["orders/delete"] },
        "InvalidParameterException",
        "Invalid scope requested: orders/delete",
      ],
      [
        { Scopes: Array.from({ length: 51 }, () => "orders/read") },
        "InvalidParameterException",
        "50 scopes or fewer",
      ],
    ];

    await Promise.all(
      refused.map(async ([change, name, says]) => {
        // When it sends one of them.
        const error = await assertThrowsErrorAsync(async () =>
          simAws
            .cognitoIdentityProvider()
            .getClientToken({ input: { ClientId, Secret, ...change } }),
        );

        // Then it is refused, saying why.
        assertIdentical(error.name, name);
        assertStringIncludes(error.message, says);
      }),
    );
  });

  it("refuses an app client that does not allow the flow", async () => {
    // Given an app client that allows the refresh flow alone.
    const { simAws, ClientId, Secret } = await machineClient({
      ExplicitAuthFlows: ["ALLOW_REFRESH_TOKEN_AUTH"],
    });

    // When it asks for a token.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .cognitoIdentityProvider()
        .getClientToken(new GetClientTokenCommand({ ClientId, Secret })),
    );

    // Then it is refused, naming the flow.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "ALLOW_CLIENT_TOKEN_AUTH");
  });

  it("refuses to combine the flow with another", async () => {
    // Given an app client asking for a user flow as well.
    // When it is created.
    const error = await assertThrowsErrorAsync(async () =>
      machineClient({
        ExplicitAuthFlows: [clientTokenFlow, "ALLOW_USER_PASSWORD_AUTH"],
      }),
    );

    // Then it is refused.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "ALLOW_CLIENT_TOKEN_AUTH");
  });
});
