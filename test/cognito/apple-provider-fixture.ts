/**
 * The Sign in with Apple provider the hosted domain tests give a pool, kept
 * apart from `federation-fixture.ts` to hold that file under the line limit.
 */

import type { SimCognitoHostedSetUp } from "./federation-fixture.js";

/**
 * What a Sign in with Apple provider is configured with: the Services ID, the
 * team and key ids, and the private key Cognito signs its client secret with.
 * The key is a placeholder, because nothing here signs anything with it.
 */
export const simCognitoAppleProviderDetails: Readonly<Record<string, string>> =
  {
    client_id: "com.example.myapp.signin",
    team_id: "TEAMID1234",
    key_id: "KEYID12345",
    private_key:
      "-----BEGIN PRIVATE KEY-----\nplaceholder\n-----END PRIVATE KEY-----",
    authorize_scopes: "email name",
  };

/**
 * Say who is signed in at the pool's Sign in with Apple provider.
 */
export function simCognitoSignedInAtApple(
  setUp: SimCognitoHostedSetUp,
  subject: string,
  claims: Readonly<Record<string, string>>,
): void {
  setUp.cognito
    .userPool(setUp.userPoolId)
    .auth.identityProviders.require("SignInWithApple")
    .signInAs({ Subject: subject, Claims: claims });
}
