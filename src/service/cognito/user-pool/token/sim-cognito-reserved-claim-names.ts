/**
 * The claims a `PreTokenGeneration` handler may not add, override or suppress.
 *
 * These are the ones real Cognito reserves: the JWT registered claims that say
 * when a token was issued and who by, and the Cognito claims that identify the
 * user and the token. A handler naming one of them changes nothing on real
 * Cognito, which drops the override without saying so.
 */
const reservedIdTokenClaims: ReadonlySet<string> = new Set([
  "acr",
  "amr",
  "at_hash",
  "aud",
  "auth_time",
  "azp",
  "cognito:username",
  "exp",
  "iat",
  "identities",
  "iss",
  "jti",
  "nbf",
  "nonce",
  "origin_jti",
  "sub",
  "token_use",
]);

/**
 * The claims a handler may not change on an access token, which only a V2_0 or
 * V3_0 handler customises.
 */
const reservedAccessTokenClaims: ReadonlySet<string> = new Set([
  "acr",
  "amr",
  "aud",
  "auth_time",
  "azp",
  "client_id",
  "device_key",
  "event_id",
  "exp",
  "iat",
  "iss",
  "jti",
  "nbf",
  "nonce",
  "origin_jti",
  "sid",
  "sub",
  "token_use",
  "username",
  "version",
]);

/**
 * Which of a sign-in's two tokens a handler is customising.
 */
export type SimCognitoCustomisedToken = "access" | "id";

/**
 * Whether real Cognito issues a claim of this token itself.
 */
export function isSimCognitoReservedClaim(
  claim: string,
  token: SimCognitoCustomisedToken,
): boolean {
  return (
    token === "id" ? reservedIdTokenClaims : reservedAccessTokenClaims
  ).has(claim);
}
