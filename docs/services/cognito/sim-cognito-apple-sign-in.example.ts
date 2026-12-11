/**
 * Signing a user in with Apple at a simulated hosted domain.
 */

import { CreateIdentityProviderCommand } from "@aws-sdk/client-cognito-identity-provider";

import type { SimAws } from "@kensio/yulin";

declare const simAws: SimAws;
declare const userPoolId: string;
// An app client listing SignInWithApple in SupportedIdentityProviders.
declare const clientId: string;

const cognito = simAws.cognitoIdentityProvider();

await cognito.createIdentityProvider(
  new CreateIdentityProviderCommand({
    UserPoolId: userPoolId,
    ProviderName: "SignInWithApple",
    ProviderType: "SignInWithApple",
    ProviderDetails: {
      client_id: "com.example.myapp.signin",
      team_id: "TEAMID1234",
      key_id: "KEYID12345",
      private_key: "-----BEGIN PRIVATE KEY-----...",
      authorize_scopes: "email name",
    },
    AttributeMapping: { email: "email", given_name: "firstName" },
  }),
);

// The first sign-in carries the name. A test picks the address, and a
// Hide My Email address is as good as any other.
const pool = cognito.userPool(userPoolId);
pool.auth.identityProviders.require("SignInWithApple").signInAs({
  Subject: "001234.abc123.1234",
  Claims: { email: "sam@example.com", firstName: "Sam" },
});

const redirect = await cognito.hostedAuthorize(pool, {
  response_type: "code",
  client_id: clientId,
  redirect_uri: "https://www.example.com/user/callback",
  scope: "openid email",
  identity_provider: "SignInWithApple",
});

console.log(redirect.username);
// "SignInWithApple_001234.abc123.1234"
