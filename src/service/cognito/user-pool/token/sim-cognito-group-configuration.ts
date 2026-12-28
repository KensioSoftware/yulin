import type { SimCognitoGroup } from "../group/sim-cognito-group.js";
import {
  simCognitoGroupsClaim,
  simCognitoPreferredRoleClaim,
  simCognitoRolesClaim,
} from "./sim-cognito-reserved-claims.js";
import type { SimCognitoTokenClaims } from "./sim-cognito-token-claims.js";

interface SimCognitoGroupConfigurationProperties {
  readonly groups: readonly string[];
  readonly roles: readonly string[];
  readonly preferredRole: string | undefined;
}

/**
 * The role of the strongest group that has one.
 *
 * Two groups can share a precedence. Real Cognito prefers their role where
 * they agree on it, and prefers none where they do not.
 */
function preferredRoleOf(
  groups: readonly SimCognitoGroup[],
): string | undefined {
  const withRoles = groups.filter((group) => group.roleArn !== undefined);
  const strongest = new Set(
    withRoles
      .filter((group) => group.precedence === withRoles[0]?.precedence)
      .map((group) => group.roleArn),
  );

  return strongest.size === 1 ? withRoles[0]?.roleArn : undefined;
}

/**
 * The groups a token says its user is in, and the IAM roles those groups give.
 *
 * A pool works this out from the user's own groups, and a `PreTokenGeneration`
 * handler can replace it for one token.
 */
export class SimCognitoGroupConfiguration {
  public readonly groups: readonly string[];
  public readonly roles: readonly string[];
  public readonly preferredRole: string | undefined;

  constructor(properties: SimCognitoGroupConfigurationProperties) {
    this.groups = properties.groups;
    this.roles = properties.roles;
    this.preferredRole = properties.preferredRole;
  }

  /**
   * The configuration of a user in these groups, strongest first.
   */
  static of(groups: readonly SimCognitoGroup[]): SimCognitoGroupConfiguration {
    const roles = groups.flatMap((group) => group.roleArn ?? []);

    return new SimCognitoGroupConfiguration({
      groups: groups.map((group) => group.name),
      roles: [...new Set(roles)],
      preferredRole: preferredRoleOf(groups),
    });
  }

  /**
   * The claims an access token carries, which is the groups alone.
   */
  accessTokenClaims(): SimCognitoTokenClaims {
    return this.groups.length === 0
      ? {}
      : { [simCognitoGroupsClaim]: [...this.groups] };
  }

  /**
   * The claims an id token carries. A user in no groups has none of the three.
   */
  idTokenClaims(): SimCognitoTokenClaims {
    return {
      ...this.accessTokenClaims(),
      ...(this.roles.length > 0 && { [simCognitoRolesClaim]: [...this.roles] }),
      ...(this.preferredRole !== undefined && {
        [simCognitoPreferredRoleClaim]: this.preferredRole,
      }),
    };
  }

  /**
   * The `groupConfiguration` a `PreTokenGeneration` handler is given.
   */
  toEvent(): object {
    return {
      groupsToOverride: [...this.groups],
      iamRolesToOverride: [...this.roles],
      ...(this.preferredRole !== undefined && {
        preferredRole: this.preferredRole,
      }),
    };
  }
}
