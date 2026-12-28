import { SimCognitoInvalidLambdaResponseException } from "../../error/sim-cognito-trigger.error.js";
import {
  isSimCognitoReservedClaim,
  type SimCognitoCustomisedToken,
} from "./sim-cognito-reserved-claim-names.js";

/**
 * The id token claims naming the IAM roles of the user's groups. Real Cognito
 * works them out from the groups, and a group override replaces them.
 */
export const simCognitoRolesClaim = "cognito:roles";
export const simCognitoPreferredRoleClaim = "cognito:preferred_role";

/**
 * The claim a group override is written against, which is the one `cognito:`
 * claim a handler may name in `claimsToSuppress`.
 */
export const simCognitoGroupsClaim = "cognito:groups";

/**
 * Refuse a claim a handler asked to add or override that it may not.
 *
 * Refusing is the divergence worth having. Real Cognito silently ignores an
 * override of a reserved claim, so a handler that appears to work here and does
 * nothing in production is exactly the failure this simulation exists to catch.
 */
export function requireSimCognitoOverridableClaim(
  claim: string,
  token: SimCognitoCustomisedToken,
): void {
  if (claim === simCognitoGroupsClaim) {
    throw new SimCognitoInvalidLambdaResponseException(
      `The PreTokenGeneration trigger returned claimsToAddOrOverride naming ` +
        `${simCognitoGroupsClaim}, which real Cognito ignores there. Use ` +
        `groupOverrideDetails.groupsToOverride to change the groups on a ` +
        `token.`,
    );
  }

  if (claim.startsWith("cognito:")) {
    throw new SimCognitoInvalidLambdaResponseException(
      `The PreTokenGeneration trigger returned claimsToAddOrOverride naming ` +
        `${claim}. Real Cognito reserves the cognito: claims and ignores an ` +
        `override of one, so the token would carry the value it was going to ` +
        `carry anyway.`,
    );
  }

  requireUnreservedClaim(claim, "claimsToAddOrOverride", token);
}

/**
 * Refuse a claim a handler asked to suppress that it may not.
 *
 * `cognito:groups` is suppressible, as it is on real Cognito, and it is the one
 * `cognito:` claim that is. Suppressing it is also how real Cognito takes the
 * role claims off a token, so a handler naming one of those directly is refused
 * and told which claim to name instead.
 */
export function requireSimCognitoSuppressibleClaim(
  claim: string,
  token: SimCognitoCustomisedToken,
): void {
  if (claim !== simCognitoGroupsClaim && claim.startsWith("cognito:")) {
    throw new SimCognitoInvalidLambdaResponseException(
      `The PreTokenGeneration trigger returned claimsToSuppress naming ` +
        `${claim}. ${simCognitoGroupsClaim} is the only cognito: claim real ` +
        `Cognito suppresses, and suppressing that one is what takes the ` +
        `cognito:roles and cognito:preferred_role claims with it.`,
    );
  }

  requireUnreservedClaim(claim, "claimsToSuppress", token);
}

function requireUnreservedClaim(
  claim: string,
  field: string,
  token: SimCognitoCustomisedToken,
): void {
  if (claim === "scope" && token === "access") {
    throw new SimCognitoInvalidLambdaResponseException(
      `The PreTokenGeneration trigger returned ${field} naming scope, which ` +
        `real Cognito changes only through scopesToAdd and scopesToSuppress.`,
    );
  }

  if (!isSimCognitoReservedClaim(claim, token)) {
    return;
  }

  throw new SimCognitoInvalidLambdaResponseException(
    `The PreTokenGeneration trigger returned ${field} naming the reserved ` +
      `claim ${claim}. Real Cognito issues that claim itself and ignores a ` +
      `handler that names it, so a token here would not carry what the ` +
      `handler asked for either.`,
  );
}
