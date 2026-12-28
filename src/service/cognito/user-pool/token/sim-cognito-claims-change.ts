import {
  simCognitoGroupsClaim,
  simCognitoPreferredRoleClaim,
  simCognitoRolesClaim,
} from "./sim-cognito-reserved-claims.js";
import type {
  SimCognitoClaimValue,
  SimCognitoTokenClaims,
} from "./sim-cognito-token-claims.js";

interface SimCognitoClaimsChangeProperties {
  readonly added: ReadonlyMap<string, SimCognitoClaimValue>;
  readonly suppressed: ReadonlySet<string>;
}

/**
 * What a `PreTokenGeneration` handler asked to change about one token's
 * claims.
 */
export class SimCognitoClaimsChange {
  private readonly added: ReadonlyMap<string, SimCognitoClaimValue>;
  private readonly suppressed: ReadonlySet<string>;

  constructor(properties: SimCognitoClaimsChangeProperties) {
    this.added = properties.added;
    // Suppressing the groups is how real Cognito takes the role claims off a
    // token as well.
    this.suppressed = properties.suppressed.has(simCognitoGroupsClaim)
      ? new Set([
          ...properties.suppressed,
          simCognitoRolesClaim,
          simCognitoPreferredRoleClaim,
        ])
      : properties.suppressed;
  }

  /**
   * The change a token is issued under when no handler asked for one.
   */
  static none(): SimCognitoClaimsChange {
    return new SimCognitoClaimsChange({
      added: new Map(),
      suppressed: new Set(),
    });
  }

  /**
   * A token's claims with this change applied.
   *
   * Suppression runs last. A claim a handler both added and suppressed is
   * suppressed, as it is on real Cognito.
   */
  applyTo(claims: SimCognitoTokenClaims): SimCognitoTokenClaims {
    return Object.fromEntries(
      Object.entries({ ...claims, ...Object.fromEntries(this.added) }).filter(
        ([name]) => !this.suppressed.has(name),
      ),
    );
  }
}
