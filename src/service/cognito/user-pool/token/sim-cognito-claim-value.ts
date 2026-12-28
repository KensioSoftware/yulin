import { isRecord } from "../../../../util/type-guard/record.js";
import { refuseSimCognitoResponse } from "./sim-cognito-claims-override-values.js";
import type { SimCognitoCustomisedToken } from "./sim-cognito-reserved-claim-names.js";
import type { SimCognitoClaimValue } from "./sim-cognito-token-claims.js";

/**
 * The id token claims real Cognito takes no list or object for.
 */
const simpleClaims: ReadonlySet<string> = new Set([
  "address",
  "email_verified",
  "phone_number_verified",
  "updated_at",
]);

function isScalar(value: unknown): value is boolean | number | string {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function isNested(value: unknown): boolean {
  if (value === null || isScalar(value)) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every((entry) => isNested(entry));
  }

  return (
    isRecord(value) && Object.values(value).every((entry) => isNested(entry))
  );
}

function isClaimValue(value: unknown): value is SimCognitoClaimValue {
  return value !== null && isNested(value);
}

/**
 * The value a V2_0 or V3_0 handler gave a claim, which can be anything JSON
 * can carry except null.
 */
export function requireSimCognitoClaimValue(
  claim: string,
  value: unknown,
  token: SimCognitoCustomisedToken,
): SimCognitoClaimValue {
  if (!isClaimValue(value)) {
    refuseSimCognitoResponse(
      `a claimsToAddOrOverride value for ${claim} that is not a string, a ` +
        `number, a boolean, a list or an object.`,
    );
  }

  if (token === "id" && simpleClaims.has(claim) && !isScalar(value)) {
    refuseSimCognitoResponse(
      `a claimsToAddOrOverride value for ${claim} that is a list or an ` +
        `object. Real Cognito takes a simple value for that id token claim.`,
    );
  }

  return value;
}

/**
 * The value of a V1_0 claim, which is always a string.
 */
export function requireSimCognitoStringClaim(
  claim: string,
  value: unknown,
): string {
  if (typeof value !== "string") {
    refuseSimCognitoResponse(
      `a claimsToAddOrOverride value for ${claim} that is not a string. ` +
        `A V1_0 trigger event carries claim values as strings, and the ` +
        `complex values arrived with the V2_0 event.`,
    );
  }

  return value;
}
