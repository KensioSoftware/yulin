import { SimCognitoClaimsChange } from "./sim-cognito-claims-change.js";
import type { SimCognitoGroupConfiguration } from "./sim-cognito-group-configuration.js";
import { SimCognitoScopeChange } from "./sim-cognito-scope-change.js";

interface SimCognitoClaimsOverrideProperties {
  readonly idToken?: SimCognitoClaimsChange | undefined;
  readonly accessToken?: SimCognitoClaimsChange | undefined;
  readonly scopes?: SimCognitoScopeChange | undefined;

  /**
   * The groups and roles the tokens are to carry, or nothing when the handler
   * said nothing about groups and the user's own are to stand.
   */
  readonly groups?: SimCognitoGroupConfiguration | undefined;
}

/**
 * What a `PreTokenGeneration` handler asked to change about the tokens a pool
 * is issuing.
 *
 * A pool with no such trigger, and a handler that returned the event without
 * writing a response, both produce an empty one of these.
 *
 * A V1_0 handler changes the id token and the groups on both tokens. A V2_0 or
 * V3_0 handler changes the access token and its scopes as well.
 */
export class SimCognitoClaimsOverride {
  public readonly idToken: SimCognitoClaimsChange;
  public readonly accessToken: SimCognitoClaimsChange;
  public readonly scopes: SimCognitoScopeChange;
  public readonly groups: SimCognitoGroupConfiguration | undefined;

  constructor(properties: SimCognitoClaimsOverrideProperties = {}) {
    this.idToken = properties.idToken ?? SimCognitoClaimsChange.none();
    this.accessToken = properties.accessToken ?? SimCognitoClaimsChange.none();
    this.scopes =
      properties.scopes ??
      new SimCognitoScopeChange({ added: [], suppressed: [] });
    this.groups = properties.groups;
  }
}
