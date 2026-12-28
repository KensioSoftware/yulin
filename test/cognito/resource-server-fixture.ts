/**
 * The resource servers a test's pool defines its custom scopes with.
 */

import { CreateResourceServerCommand } from "@aws-sdk/client-cognito-identity-provider";

import type { SimCognitoIdentityProvider } from "../../src/service/cognito/index.js";

/**
 * Create a resource server for each identifier, with the scopes named beside
 * it.
 */
export async function makeResourceServers(
  cognito: SimCognitoIdentityProvider,
  userPoolId: string,
  resourceServers: Readonly<Record<string, readonly string[]>> = {},
): Promise<void> {
  await Promise.all(
    Object.entries(resourceServers).map(async ([identifier, scopeNames]) =>
      cognito.createResourceServer(
        new CreateResourceServerCommand({
          UserPoolId: userPoolId,
          Identifier: identifier,
          Name: "api",
          Scopes: scopeNames.map((name) => ({
            ScopeName: name,
            ScopeDescription: `May ${name}`,
          })),
        }),
      ),
    ),
  );
}
