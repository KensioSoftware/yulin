/**
 * Linking a Google subject to a user of the pool's own, then signing in
 * through Google as that user.
 */

import {
  AdminCreateUserCommand,
  AdminLinkProviderForUserCommand,
  CreateIdentityProviderCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  CreateUserPoolDomainCommand,
} from "@aws-sdk/client-cognito-identity-provider";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultRegionName: "eu-west-2" });
const cognito = simAws.cognitoIdentityProvider();

const created = await cognito.createUserPool(
  new CreateUserPoolCommand({ PoolName: "myapp-users" }),
);
const userPoolId = String(created.UserPool?.Id);

await cognito.createIdentityProvider(
  new CreateIdentityProviderCommand({
    UserPoolId: userPoolId,
    ProviderName: "Google",
    ProviderType: "Google",
    ProviderDetails: {
      client_id: "google-client-id",
      client_secret: "google-client-secret",
      authorize_scopes: "openid email",
    },
    AttributeMapping: { email: "email" },
  }),
);
const client = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId: userPoolId,
    ClientName: "web",
    AllowedOAuthFlowsUserPoolClient: true,
    AllowedOAuthFlows: ["code"],
    AllowedOAuthScopes: ["openid", "email"],
    CallbackURLs: ["https://www.example.com/callback"],
    SupportedIdentityProviders: ["COGNITO", "Google"],
  }),
);
await cognito.createUserPoolDomain(
  new CreateUserPoolDomainCommand({ UserPoolId: userPoolId, Domain: "myapp" }),
);
await cognito.adminCreateUser(
  new AdminCreateUserCommand({
    UserPoolId: userPoolId,
    Username: "alice",
    UserAttributes: [{ Name: "email", Value: "alice@example.com" }],
  }),
);

await cognito.adminLinkProviderForUser(
  new AdminLinkProviderForUserCommand({
    UserPoolId: userPoolId,
    DestinationUser: {
      ProviderName: "Cognito",
      ProviderAttributeValue: "alice",
    },
    SourceUser: {
      ProviderName: "Google",
      ProviderAttributeName: "Cognito_Subject",
      ProviderAttributeValue: "109876543210987654321",
    },
  }),
);

const pool = cognito.userPool(userPoolId);

pool.auth.identityProviders.require("Google").signInAs({
  Subject: "109876543210987654321",
  Claims: { email: "alice@example.com" },
});

const redirect = await cognito.hostedAuthorize(pool, {
  response_type: "code",
  client_id: client.UserPoolClient?.ClientId,
  redirect_uri: "https://www.example.com/callback",
  identity_provider: "Google",
});

console.log(redirect.username); // "alice"
