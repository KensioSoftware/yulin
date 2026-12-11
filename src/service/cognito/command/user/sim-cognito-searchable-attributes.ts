import type { SimCognitoUser } from "../../user-pool/user/sim-cognito-user.js";

/**
 * Reads one user's value for a searchable attribute.
 */
export type SimCognitoFilterValue = (
  user: SimCognitoUser,
) => string | undefined;

/**
 * How each attribute Cognito can search is read from a user.
 *
 * `username` and `sub` are the user's own rather than attributes it holds.
 * `cognito:user_status` is the status, and `status` is whether the user is
 * enabled, which the console calls Enabled and the filter names `Enabled` or
 * `Disabled`.
 */
export const simCognitoSearchable: ReadonlyMap<string, SimCognitoFilterValue> =
  new Map<string, SimCognitoFilterValue>([
    ["username", (user): string => user.username],
    ["sub", (user): string => user.sub],
    ["cognito:user_status", (user): string => user.status.value],
    ["status", (user): string => enabledValue(user)],
    ...[
      "email",
      "phone_number",
      "name",
      "given_name",
      "family_name",
      "preferred_username",
    ].map((name): [string, SimCognitoFilterValue] => [
      name,
      (user): string | undefined => user.attributeValues.get(name),
    ]),
  ]);

/**
 * What the `status` filter compares a user against.
 */
function enabledValue(user: SimCognitoUser): string {
  if (user.enabled) {
    return "Enabled";
  }

  return "Disabled";
}

/**
 * The attributes compared without regard to case. AWS documents
 * `cognito:user_status` as the only one.
 */
export const simCognitoCaseInsensitiveSearch = new Set(["cognito:user_status"]);
