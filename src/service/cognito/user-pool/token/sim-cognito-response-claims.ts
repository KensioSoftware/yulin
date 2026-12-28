import { SimCognitoClaimsChange } from "./sim-cognito-claims-change.js";
import {
  refuseSimCognitoResponse,
  requireSimCognitoResponseObject,
  requireSimCognitoResponseStrings,
} from "./sim-cognito-claims-override-values.js";
import {
  requireSimCognitoOverridableClaim,
  requireSimCognitoSuppressibleClaim,
} from "./sim-cognito-reserved-claims.js";
import type { SimCognitoCustomisedToken } from "./sim-cognito-reserved-claim-names.js";
import type { SimCognitoClaimValue } from "./sim-cognito-token-claims.js";

interface SimCognitoResponseClaimsRules {
  /** Which token the claims are for, which decides the ones it reserves. */
  readonly token: SimCognitoCustomisedToken;

  /**
   * The app client the token is for. An access token can be given an `aud`,
   * and this is the only value it can hold.
   */
  readonly clientId: string;

  /** Read one claim's value, refusing one the trigger version cannot carry. */
  readonly value: (claim: string, value: unknown) => SimCognitoClaimValue;
}

/**
 * Read the claims a handler asked to add, override and suppress on one token.
 */
export function readSimCognitoResponseClaims(
  fields: Record<string, unknown>,
  rules: SimCognitoResponseClaimsRules,
): SimCognitoClaimsChange {
  return new SimCognitoClaimsChange({
    added: readAdded(fields["claimsToAddOrOverride"] ?? {}, rules),
    suppressed: readSuppressed(fields["claimsToSuppress"], rules.token),
  });
}

function readAdded(
  value: unknown,
  rules: SimCognitoResponseClaimsRules,
): ReadonlyMap<string, SimCognitoClaimValue> {
  const added = new Map<string, SimCognitoClaimValue>();
  const claims = Object.entries(
    requireSimCognitoResponseObject(value, "claimsToAddOrOverride"),
  );

  for (const [claim, claimValue] of claims) {
    if (claim === "aud" && rules.token === "access") {
      requireOwnAudience(claimValue, rules.clientId);
    } else {
      requireSimCognitoOverridableClaim(claim, rules.token);
    }

    added.set(claim, rules.value(claim, claimValue));
  }

  return added;
}

function readSuppressed(
  value: unknown,
  token: SimCognitoCustomisedToken,
): ReadonlySet<string> {
  const claims = requireSimCognitoResponseStrings(value, "claimsToSuppress");

  for (const claim of claims) {
    requireSimCognitoSuppressibleClaim(claim, token);
  }

  return new Set(claims);
}

/**
 * Refuse an access token audience other than the app client the token is for.
 */
function requireOwnAudience(value: unknown, clientId: string): void {
  if (value !== clientId) {
    refuseSimCognitoResponse(
      `a claimsToAddOrOverride aud that is not the app client id. Real ` +
        `Cognito takes an access token aud only where it matches the ` +
        `app client of the session.`,
    );
  }
}
