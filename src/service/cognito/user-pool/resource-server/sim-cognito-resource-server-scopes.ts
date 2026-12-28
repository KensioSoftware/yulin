import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";

/**
 * One scope of a resource server, as a request writes it and a described
 * resource server reports it.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ResourceServerScopeType.html
 */
export interface SimCognitoResourceServerScopeType {
  readonly ScopeName?: string | undefined;
  readonly ScopeDescription?: string | undefined;
}

/**
 * The most scopes one resource server holds.
 */
const mostScopes = 100;

/**
 * The most characters a scope name or its description holds.
 */
const mostCharacters = 256;

/**
 * What a scope name is made of. A slash is missing on purpose, because the
 * slash is what separates a resource server from its scope.
 */
// oxlint-disable-next-line security/detect-unsafe-regex -- no nested quantifier.
const scopeNamePattern = /^[\u{21}\u{23}-\u{2E}\u{30}-\u{5B}\u{5D}-\u{7E}]+$/u;

/**
 * The scopes one simulated resource server defines.
 */
export class SimCognitoResourceServerScopes {
  private readonly descriptions = new Map<string, string>();

  constructor(
    requested: readonly SimCognitoResourceServerScopeType[] | undefined,
  ) {
    const scopes = requested ?? [];

    if (scopes.length > mostScopes) {
      throw new SimCognitoInvalidParameterException(
        `Scopes must hold ${String(mostScopes)} scopes or fewer`,
      );
    }

    for (const scope of scopes) {
      this.add(scope);
    }
  }

  private static requiredName(name: string | undefined): string {
    if (
      name === undefined ||
      name.length > mostCharacters ||
      !scopeNamePattern.test(name)
    ) {
      throw new SimCognitoInvalidParameterException(
        `ScopeName '${String(name)}' must be 1 to ${String(mostCharacters)} ` +
          `printable characters with no space, slash, quote or backslash`,
      );
    }

    return name;
  }

  private static requiredDescription(
    name: string,
    description: string | undefined,
  ): string {
    if (
      description === undefined ||
      description === "" ||
      description.length > mostCharacters
    ) {
      throw new SimCognitoInvalidParameterException(
        `ScopeDescription of scope '${name}' must be 1 to ` +
          `${String(mostCharacters)} characters`,
      );
    }

    return description;
  }

  /**
   * Whether this resource server defines a scope of this name.
   */
  has(scopeName: string): boolean {
    return this.descriptions.has(scopeName);
  }

  /**
   * These scopes as a described resource server reports them.
   */
  toOutput(): readonly SimCognitoResourceServerScopeType[] {
    return this.descriptions
      .entries()
      .map(([name, description]) => ({
        ScopeName: name,
        ScopeDescription: description,
      }))
      .toArray();
  }

  private add(scope: SimCognitoResourceServerScopeType): void {
    const name = SimCognitoResourceServerScopes.requiredName(scope.ScopeName);

    if (this.has(name)) {
      throw new SimCognitoInvalidParameterException(
        `Scopes names the scope '${name}' more than once`,
      );
    }

    this.descriptions.set(
      name,
      SimCognitoResourceServerScopes.requiredDescription(
        name,
        scope.ScopeDescription,
      ),
    );
  }
}
