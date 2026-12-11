import type { SimCognitoUserPoolIdentityProvider } from "./sim-cognito-user-pool-identity-provider.js";

/**
 * One entry of a user's `identities`, in the shape an id token carries it.
 *
 * `issuer` is null for the social providers, which have one issuer each, and
 * names the issuer for a SAML or OIDC provider. `primary` is true for the
 * identity a federated user was created for, and false for one
 * `AdminLinkProviderForUser` linked to a user afterwards.
 */
export interface SimCognitoIdentityClaim {
  readonly userId: string;
  readonly providerName: string;
  readonly providerType: string;
  readonly issuer: string | null;

  /**
   * Whether this is the identity the user signs in as, which Cognito writes as
   * the string `"true"` rather than as a boolean, in the token as well as in
   * the attribute.
   */
  readonly primary: string;

  /** When the identity was linked, in milliseconds, written as a string. */
  readonly dateCreated: string;
}

interface SimCognitoFederatedIdentityProperties {
  readonly userId: string;
  readonly providerName: string;
  readonly providerType: string;
  readonly issuer: string | undefined;
  readonly createdAt: Date;

  /**
   * Whether the user was created for this identity. One linked to a user that
   * already existed is not primary. Defaults to true.
   */
  readonly primary?: boolean;
}

/**
 * Where a federated user came from.
 *
 * Cognito records this on the user it creates for an external subject, and
 * reports it in two places: as an `identities` attribute holding JSON, and as
 * an `identities` claim in the id token holding the same thing as an array. A
 * request cannot set it, so it lives on the user rather than among its
 * attributes, in the same way `sub` does.
 */
export class SimCognitoFederatedIdentity {
  public readonly userId: string;
  public readonly providerName: string;
  public readonly providerType: string;
  public readonly issuer: string | null;
  public readonly dateCreated: number;
  public readonly primary: boolean;

  constructor(properties: SimCognitoFederatedIdentityProperties) {
    this.userId = properties.userId;
    this.providerName = properties.providerName;
    this.providerType = properties.providerType;
    this.issuer = properties.issuer ?? null;
    this.dateCreated = properties.createdAt.getTime();
    this.primary = properties.primary ?? true;
  }

  /**
   * The identity a provider signs a subject in as. It is primary unless it
   * was linked to a user that already existed.
   */
  static of(
    provider: SimCognitoUserPoolIdentityProvider,
    userId: string,
    createdAt: Date,
    primary = true,
  ): SimCognitoFederatedIdentity {
    return new SimCognitoFederatedIdentity({
      userId,
      providerName: provider.name,
      providerType: provider.type.value,
      issuer: provider.issuer,
      createdAt,
      primary,
    });
  }

  /** Whether this is the identity a provider names by this subject. */
  isFor(providerName: string, userId: string): boolean {
    return this.providerName === providerName && this.userId === userId;
  }

  /**
   * This identity as a token claim carries it.
   *
   * `primary` and `dateCreated` are strings, which is how the AWS
   * documentation's own id token example writes them.
   */
  toClaim(): SimCognitoIdentityClaim {
    return {
      userId: this.userId,
      providerName: this.providerName,
      providerType: this.providerType,
      issuer: this.issuer,
      primary: String(this.primary),
      dateCreated: String(this.dateCreated),
    };
  }
}
