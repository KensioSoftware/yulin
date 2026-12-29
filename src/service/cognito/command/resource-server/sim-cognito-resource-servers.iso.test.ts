import {
  CognitoIdentityProviderClient,
  CreateResourceServerCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  DeleteResourceServerCommand,
  DescribeResourceServerCommand,
  DescribeUserPoolClientCommand,
  ListResourceServersCommand,
  UpdateResourceServerCommand,
  type CreateResourceServerCommandInput,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCognitoIdentityProvider } from "../../sim-cognito-identity-provider.js";

describe("sim Cognito resource servers", () => {
  async function createdPool(
    cognito: SimCognitoIdentityProvider,
  ): Promise<string> {
    const created = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: faker.word.noun() }),
    );
    assertNonNullable(created.UserPool?.Id);

    return created.UserPool.Id;
  }

  it("is created, described, listed, updated and deleted through the SDK", async () => {
    // Given an intercepted SDK client and a pool.
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new CognitoIdentityProviderClient({ region: "us-east-1" });
    simSdk.intercept(client);

    const UserPoolId = await createdPool(simAws.cognitoIdentityProvider());
    const Identifier = faker.internet.url({ appendSlash: false });
    const read = { ScopeName: "read", ScopeDescription: "Read orders" };
    const write = { ScopeName: "write", ScopeDescription: "Place orders" };

    // When a resource server is created with one scope.
    const created = await client.send(
      new CreateResourceServerCommand({
        UserPoolId,
        Identifier,
        Name: "orders",
        Scopes: [read],
      }),
    );

    // Then it is described and listed the way it was created.
    const server = { UserPoolId, Identifier, Name: "orders", Scopes: [read] };
    assertObjectEquals(created.ResourceServer, server);

    const described = await client.send(
      new DescribeResourceServerCommand({ UserPoolId, Identifier }),
    );
    assertObjectEquals(described.ResourceServer, server);

    // When its scopes are replaced.
    await client.send(
      new UpdateResourceServerCommand({
        UserPoolId,
        Identifier,
        Name: "orders api",
        Scopes: [write],
      }),
    );

    // Then the list reports the replacement.
    const listed = await client.send(
      new ListResourceServersCommand({ UserPoolId, MaxResults: 10 }),
    );
    assertArrayEquals(listed.ResourceServers, [
      { ...server, Name: "orders api", Scopes: [write] },
    ]);

    // When it is deleted.
    await client.send(
      new DeleteResourceServerCommand({ UserPoolId, Identifier }),
    );

    // Then it is gone.
    const error = await assertThrowsErrorAsync(async () =>
      client.send(
        new DescribeResourceServerCommand({ UserPoolId, Identifier }),
      ),
    );
    assertIdentical(error.name, "ResourceNotFoundException");
  });

  it("lists a page at a time", async () => {
    // Given a pool with three resource servers.
    const cognito = new SimAws().cognitoIdentityProvider();
    const UserPoolId = await createdPool(cognito);

    for (const Identifier of ["orders", "stock", "billing"]) {
      // oxlint-disable-next-line no-await-in-loop -- the list is in creation order
      await cognito.createResourceServer(
        new CreateResourceServerCommand({
          UserPoolId,
          Identifier,
          Name: Identifier,
        }),
      );
    }

    // When they are listed two at a time.
    const first = await cognito.listResourceServers(
      new ListResourceServersCommand({ UserPoolId, MaxResults: 2 }),
    );
    assertArrayLength(first.ResourceServers, 2);
    const second = await cognito.listResourceServers(
      new ListResourceServersCommand({
        UserPoolId,
        MaxResults: 2,
        NextToken: first.NextToken,
      }),
    );

    // Then the token leads to the last of them.
    assertArrayLength(second.ResourceServers, 1);
    assertIdentical(second.ResourceServers[0].Identifier, "billing");
    assertUndefined(second.NextToken);
  });

  it("clears the scopes an update leaves out and leaves the app client alone", async () => {
    // Given an app client allowed a custom scope.
    const cognito = new SimAws().cognitoIdentityProvider();
    const UserPoolId = await createdPool(cognito);
    await cognito.createResourceServer(
      new CreateResourceServerCommand({
        UserPoolId,
        Identifier: "orders",
        Name: "orders",
        Scopes: [{ ScopeName: "read", ScopeDescription: "Read orders" }],
      }),
    );
    const created = await cognito.createUserPoolClient(
      new CreateUserPoolClientCommand({
        UserPoolId,
        ClientName: "worker",
        GenerateSecret: true,
        AllowedOAuthFlowsUserPoolClient: true,
        AllowedOAuthFlows: ["client_credentials"],
        AllowedOAuthScopes: ["orders/read"],
      }),
    );

    // When the resource server is updated with a name alone.
    const updated = await cognito.updateResourceServer(
      new UpdateResourceServerCommand({
        UserPoolId,
        Identifier: "orders",
        Name: "orders",
      }),
    );

    // Then its scopes are gone, and the client still lists the one it had.
    assertArrayEquals(updated.ResourceServer?.Scopes, []);
    const described = await cognito.describeUserPoolClient(
      new DescribeUserPoolClientCommand({
        UserPoolId,
        ClientId: created.UserPoolClient?.ClientId,
      }),
    );
    assertArrayEquals(described.UserPoolClient?.AllowedOAuthScopes, [
      "orders/read",
    ]);
  });

  it("refuses an app client asking for a scope nothing defines", async () => {
    // Given a pool with no resource servers.
    const cognito = new SimAws().cognitoIdentityProvider();
    const UserPoolId = await createdPool(cognito);

    // When an app client is created with a custom scope.
    const error = await assertThrowsErrorAsync(async () =>
      cognito.createUserPoolClient(
        new CreateUserPoolClientCommand({
          UserPoolId,
          ClientName: "worker",
          AllowedOAuthFlowsUserPoolClient: true,
          AllowedOAuthFlows: ["code"],
          AllowedOAuthScopes: ["orders/read"],
          CallbackURLs: ["https://www.example.com/callback"],
        }),
      ),
    );

    // Then it is refused, naming the scope.
    assertIdentical(error.name, "ScopeDoesNotExistException");
    assertStringIncludes(error.message, "orders/read");
  });

  it("refuses a resource server real Cognito would refuse", async () => {
    // Given a pool holding one resource server, and requests with one thing
    // wrong in each.
    const cognito = new SimAws().cognitoIdentityProvider();
    const UserPoolId = await createdPool(cognito);
    const valid = { UserPoolId, Identifier: "orders", Name: "orders" };
    await cognito.createResourceServer(new CreateResourceServerCommand(valid));

    const scope = { ScopeName: "read", ScopeDescription: "Read" };
    const refused: readonly [
      Partial<CreateResourceServerCommandInput>,
      string,
    ][] = [
      [{}, "orders already exists"],
      [{ Identifier: undefined }, "Identifier 'undefined' must be"],
      [{ Identifier: "my orders" }, "Identifier 'my orders' must be"],
      [{ Identifier: "aws.cognito" }, "is reserved"],
      [{ Identifier: "a", Name: "a/b" }, "Name 'a/b'"],
      [{ Identifier: "a", Name: undefined }, "Name 'undefined'"],
      [
        { Identifier: "a", Scopes: [{ ...scope, ScopeName: "a/b" }] },
        "ScopeName 'a/b'",
      ],
      [
        { Identifier: "a", Scopes: [{ ...scope, ScopeDescription: "" }] },
        "ScopeDescription of scope 'read'",
      ],
      [{ Identifier: "a", Scopes: [scope, scope] }, "more than once"],
      [
        {
          Identifier: "a",
          Scopes: Array.from({ length: 101 }, (_, index) => ({
            ...scope,
            ScopeName: `read-${String(index)}`,
          })),
        },
        "100 scopes or fewer",
      ],
    ];

    await Promise.all(
      refused.map(async ([change, says]) => {
        // When one of them is sent.
        const error = await assertThrowsErrorAsync(async () =>
          cognito.createResourceServer({ input: { ...valid, ...change } }),
        );

        // Then it is refused, saying what was wrong.
        assertIdentical(error.name, "InvalidParameterException");
        assertStringIncludes(error.message, says);
      }),
    );
  });
});
