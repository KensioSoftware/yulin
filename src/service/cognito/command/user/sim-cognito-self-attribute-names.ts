import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";
import { simCognitoVerifiableAttributeNames } from "../../user-pool/sim-cognito-auto-verified-attributes.js";
import type { SimCognitoUser } from "../../user-pool/user/sim-cognito-user.js";

const verifiedFlags = new Set<string | undefined>(
  simCognitoVerifiableAttributeNames.map((name) => `${name}_verified`),
);

/**
 * Refuse a user writing its own `email_verified` or `phone_number_verified`.
 *
 * Real Cognito gives no app client write access to either.
 */
export function requireSimCognitoOwnAttributes(
  names: readonly (string | undefined)[],
): void {
  if (names.some((name) => verifiedFlags.has(name))) {
    throw new SimCognitoNotAuthorizedException(
      "A client attempted to write unauthorized attribute",
    );
  }
}

/**
 * Read the attribute a verification request names, or refuse one Cognito has
 * no way to verify.
 */
export function requireSimCognitoVerifiableAttribute(
  name: string | undefined,
): string {
  if (
    name === undefined ||
    !simCognitoVerifiableAttributeNames.includes(name)
  ) {
    throw new SimCognitoInvalidParameterException(
      `AttributeName '${String(name)}' is not an attribute Cognito can ` +
        `verify. Only ${simCognitoVerifiableAttributeNames.join(" and ")} ` +
        `can be`,
    );
  }

  return name;
}

/**
 * The value a verification code goes to.
 *
 * A value the pool is holding until it is verified comes before the one the
 * user has now.
 */
export function requireSimCognitoValueToVerify(
  user: SimCognitoUser,
  name: string,
): string {
  const value =
    user.verification.pendingValue(name) ?? user.attributeValues.get(name);

  if (value === undefined) {
    throw new SimCognitoInvalidParameterException(
      `User ${user.username} has no ${name} to verify`,
    );
  }

  return value;
}
