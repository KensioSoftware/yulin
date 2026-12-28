import {
  refuseSimCognitoResponse,
  requireSimCognitoResponseStrings,
} from "./sim-cognito-claims-override-values.js";

interface SimCognitoScopeChangeProperties {
  readonly added: readonly string[];
  readonly suppressed: readonly string[];
}

/**
 * What a `PreTokenGeneration` handler asked to change about the scopes of an
 * access token.
 */
export class SimCognitoScopeChange {
  private readonly added: readonly string[];
  private readonly suppressed: readonly string[];

  constructor(properties: SimCognitoScopeChangeProperties) {
    this.added = properties.added;
    this.suppressed = properties.suppressed;
  }

  /**
   * The scopes a token carries once this change has been applied. A scope both
   * added and suppressed is suppressed, the way a claim is.
   */
  applyTo(scopes: readonly string[]): readonly string[] {
    return [...new Set([...scopes, ...this.added])].filter(
      (scope) => !this.suppressed.includes(scope),
    );
  }
}

/**
 * Read the scope changes out of an `accessTokenGeneration`.
 */
export function readSimCognitoScopeChange(
  fields: Record<string, unknown>,
): SimCognitoScopeChange {
  const added = requireSimCognitoResponseStrings(
    fields["scopesToAdd"],
    "scopesToAdd",
  );

  if (added.some((scope) => scope === "" || /\s/u.test(scope))) {
    refuseSimCognitoResponse("a scopesToAdd with a blank in it.");
  }

  return new SimCognitoScopeChange({
    added,
    suppressed: requireSimCognitoResponseStrings(
      fields["scopesToSuppress"],
      "scopesToSuppress",
    ),
  });
}
