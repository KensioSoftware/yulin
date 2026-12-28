import { simCognitoCustomAttributePrefix } from "../../user-pool/schema/sim-cognito-schema-attribute-name.js";

/**
 * The attributes each OpenID Connect scope reaches at the userInfo endpoint,
 * as AWS documents them. `profile` reaches the pool's custom attributes too.
 */
const attributesByScope: ReadonlyMap<string, readonly string[]> = new Map([
  [
    "profile",
    [
      "name",
      "family_name",
      "given_name",
      "middle_name",
      "nickname",
      "preferred_username",
      "profile",
      "picture",
      "website",
      "gender",
      "birthdate",
      "zoneinfo",
      "locale",
      "updated_at",
    ],
  ],
  ["email", ["email", "email_verified"]],
  ["phone", ["phone_number", "phone_number_verified"]],
]);

/**
 * Whether an access token's scopes let the userInfo endpoint return an
 * attribute.
 *
 * `openid` alone returns every attribute. Any of the other three beside it
 * narrows the answer to what those scopes name. A custom scope, or
 * `aws.cognito.signin.user.admin`, changes nothing.
 */
export function simCognitoUserInfoReturns(
  scopes: readonly string[],
  attribute: string,
): boolean {
  const narrowing = scopes.filter((scope) => attributesByScope.has(scope));

  if (narrowing.length === 0) {
    return true;
  }

  if (attribute.startsWith(simCognitoCustomAttributePrefix)) {
    return narrowing.includes("profile");
  }

  return narrowing.some(
    (scope) => attributesByScope.get(scope)?.includes(attribute) === true,
  );
}
