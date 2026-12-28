import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import type { SimCognitoUserPoolId } from "../sim-cognito-user-pool-id.js";
import {
  SimCognitoResourceServerScopes,
  type SimCognitoResourceServerScopeType,
} from "./sim-cognito-resource-server-scopes.js";

/**
 * What a resource server name is made of, and how long it may be.
 */
const namePattern = /^[\w\s+=,.@-]{1,256}$/u;

/**
 * The settable properties of a resource server, as a request sends them.
 */
export interface SimCognitoResourceServerSettingsInput {
  readonly Name?: string | undefined;
  readonly Scopes?: readonly SimCognitoResourceServerScopeType[] | undefined;
}

interface SimCognitoResourceServerProperties {
  readonly identifier: string;
  readonly userPoolId: SimCognitoUserPoolId;
  readonly settings: SimCognitoResourceServerSettingsInput;
}

function requiredName(requested: string | undefined): string {
  if (requested === undefined || !namePattern.test(requested)) {
    throw new SimCognitoInvalidParameterException(
      `Name '${String(requested)}' of a resource server must be 1 to 256 ` +
        `letters, digits, spaces and any of _+=,.@-`,
    );
  }

  return requested;
}

/**
 * One simulated resource server of a user pool.
 *
 * A resource server is an API that accepts the pool's access tokens, and the
 * custom scopes that API reads. An app client is allowed a scope as
 * `identifier/scopeName`, and that is how the `scope` claim carries it.
 */
export class SimCognitoResourceServer {
  public readonly identifier: string;
  public readonly userPoolId: SimCognitoUserPoolId;

  #name: string;
  #scopes: SimCognitoResourceServerScopes;

  constructor(properties: SimCognitoResourceServerProperties) {
    this.identifier = properties.identifier;
    this.userPoolId = properties.userPoolId;
    this.#name = requiredName(properties.settings.Name);
    this.#scopes = new SimCognitoResourceServerScopes(
      properties.settings.Scopes,
    );
  }

  /**
   * The resource server's friendly name.
   */
  get name(): string {
    return this.#name;
  }

  /**
   * The custom scopes this resource server defines.
   */
  get scopes(): SimCognitoResourceServerScopes {
    return this.#scopes;
  }

  /**
   * Replace the name and the scopes.
   *
   * An update that leaves `Scopes` out clears them, as real Cognito resets
   * anything an `UpdateResourceServer` request leaves out.
   */
  update(settings: SimCognitoResourceServerSettingsInput): void {
    const name = requiredName(settings.Name);

    this.#scopes = new SimCognitoResourceServerScopes(settings.Scopes);
    this.#name = name;
  }

  /**
   * Whether a scope, written `identifier/scopeName`, is one of this resource
   * server's.
   */
  defines(scope: string): boolean {
    const separator = scope.lastIndexOf("/");

    return (
      separator !== -1 &&
      scope.slice(0, separator) === this.identifier &&
      this.#scopes.has(scope.slice(separator + 1))
    );
  }
}
