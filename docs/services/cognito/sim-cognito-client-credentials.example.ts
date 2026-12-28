/**
 * An application getting an access token for itself, with a custom scope.
 */

import {
  CreateResourceServerCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  CreateUserPoolDomainCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { CognitoJwtVerifier } from "aws-jwt-verify";

import { SimAws } from "@kensio/yulin";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
const cognito = simAws.cognitoIdentityProvider();

const pool = await cognito.createUserPool(
  new CreateUserPoolCommand({ PoolName: "myapp-services" }),
);
const userPoolId = pool.UserPool!.Id!;

await cognito.createUserPoolDomain(
  new CreateUserPoolDomainCommand({
    UserPoolId: userPoolId,
    Domain: "myapp-services",
  }),
);

await cognito.createResourceServer(
  new CreateResourceServerCommand({
    UserPoolId: userPoolId,
    Identifier: "https://orders.example.com",
    Name: "Orders API",
    Scopes: [
      { ScopeName: "read", ScopeDescription: "Read orders" },
      { ScopeName: "write", ScopeDescription: "Place orders" },
    ],
  }),
);

const appClient = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId: userPoolId,
    ClientName: "nightly-report",
    GenerateSecret: true,
    AllowedOAuthFlowsUserPoolClient: true,
    AllowedOAuthFlows: ["client_credentials"],
    AllowedOAuthScopes: ["https://orders.example.com/read"],
  }),
);
const clientId = appClient.UserPoolClient!.ClientId!;
const clientSecret = appClient.UserPoolClient!.ClientSecret!;

const response = await new SimAwsHttp({ simAws }).fetch(
  "https://myapp-services.auth.eu-west-2.amazoncognito.com/oauth2/token",
  {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "https://orders.example.com/read",
    }).toString(),
  },
);
const { access_token: accessToken } = (await response.json()) as {
  access_token: string;
};

// The Orders API verifies the token and the scope it needs.
const verifier = CognitoJwtVerifier.create({
  userPoolId,
  tokenUse: "access",
  clientId,
  scope: "https://orders.example.com/read",
});
verifier.cacheJwks(cognito.userPool(userPoolId).jwks());

const payload = await verifier.verify(accessToken);

console.log(payload.sub === clientId); // true
