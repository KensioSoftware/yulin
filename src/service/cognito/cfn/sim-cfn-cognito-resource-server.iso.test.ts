import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deployFailure,
  deploySuccess,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/cognito/cfn-deploy.js";
import { SimCognitoUserPoolClient } from "../user-pool/client/sim-cognito-user-pool-client.js";
import { SimCognitoUserPool } from "../user-pool/sim-cognito-user-pool.js";

describe("Cognito CloudFormation resource servers", () => {
  const pool = {
    Type: "AWS::Cognito::UserPool",
    Properties: { UserPoolName: "myapp-users" },
  };
  const ordersApi = {
    Type: "AWS::Cognito::UserPoolResourceServer",
    Properties: {
      UserPoolId: { Ref: "Pool" },
      Identifier: "orders",
      Name: "orders",
      Scopes: [{ ScopeName: "read", ScopeDescription: "Read orders" }],
    },
  };

  it("deploys a machine client the way CDK writes one", async () => {
    // Given the template CDK synthesizes for a resource server and an app
    // client given `OAuthScope.resourceServer`, which joins the identifier Ref
    // to the scope name.
    const simAws = simAwsInEuWest2();
    const resources = {
      Pool: pool,
      OrdersApi: ordersApi,
      Worker: {
        Type: "AWS::Cognito::UserPoolClient",
        Properties: {
          UserPoolId: { Ref: "Pool" },
          GenerateSecret: true,
          AllowedOAuthFlowsUserPoolClient: true,
          AllowedOAuthFlows: ["client_credentials"],
          AllowedOAuthScopes: [
            { "Fn::Join": ["", [{ Ref: "OrdersApi" }, "/read"]] },
          ],
          SupportedIdentityProviders: ["COGNITO"],
        },
      },
    };

    // When it is deployed.
    const stack = await deploySuccess(simAws, resources, {
      Identifier: { Value: { Ref: "OrdersApi" } },
    });

    // Then the client is allowed the resource server's scope.
    const client = stack.getResource("Worker")?.simResource;
    assertInstanceOf(client, SimCognitoUserPoolClient);
    assertArrayEquals(client.oauth.scopes, ["orders/read"]);
    assertIdentical(stack.outputs.get("Identifier")?.value, "orders");

    // When the stack is deleted.
    const userPool = stack.getResource("Pool")?.simResource;
    assertInstanceOf(userPool, SimCognitoUserPool);
    await stack.teardown();

    // Then the resource server went with it.
    assertUndefined(userPool.auth.resourceServers.find("orders"));
  });

  it("deploys an app client with the OAuth settings CDK defaults to", async () => {
    // Given the template CDK synthesizes for `pool.addClient("Client")`, which
    // allows both browser grants and every scope Cognito defines.
    const resources = {
      Pool: pool,
      Client: {
        Type: "AWS::Cognito::UserPoolClient",
        Properties: {
          UserPoolId: { Ref: "Pool" },
          AllowedOAuthFlows: ["implicit", "code"],
          AllowedOAuthFlowsUserPoolClient: true,
          AllowedOAuthScopes: [
            "profile",
            "phone",
            "email",
            "openid",
            "aws.cognito.signin.user.admin",
          ],
          CallbackURLs: ["https://example.com"],
          SupportedIdentityProviders: ["COGNITO"],
        },
      },
    };

    // When it is deployed.
    const stack = await deploySuccess(simAwsInEuWest2(), resources);

    // Then the client is allowed both.
    const client = stack.getResource("Client")?.simResource;
    assertInstanceOf(client, SimCognitoUserPoolClient);
    assertTrue(client.oauth.allowsCodeGrant);
    assertTrue(client.oauth.allowsImplicitGrant);
  });

  it("records a property it does not model and carries on", async () => {
    // Given a resource server with a property CloudFormation might add.
    const resources = {
      Pool: pool,
      OrdersApi: {
        ...ordersApi,
        Properties: { ...ordersApi.Properties, Audience: "orders" },
      },
    };

    // When it is deployed.
    const stack = await deploySuccess(simAwsInEuWest2(), resources);

    // Then the property is recorded against the Resource.
    assertStringIncludes(ignoredReasons(stack).join("\n"), "OrdersApi");
  });

  it("refuses an attribute the Resource does not publish", async () => {
    // Given an output reading an attribute of a resource server.
    // When it is deployed.
    const error = await deployFailure(
      simAwsInEuWest2(),
      { Pool: pool, OrdersApi: ordersApi },
      { Name: { Value: { "Fn::GetAtt": ["OrdersApi", "Name"] } } },
    );

    // Then the refusal names the Resource type and the attribute.
    assertStringIncludes(
      error.message,
      "Unsupported AWS::Cognito::UserPoolResourceServer attribute Name",
    );
  });
});
