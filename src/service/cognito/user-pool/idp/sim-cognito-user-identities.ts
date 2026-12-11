import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import { SimCognitoLimitExceededException } from "../../error/sim-cognito-limit.error.js";
import type { SimCognitoAttributeType } from "../user/sim-cognito-user-attributes.js";
import type {
  SimCognitoFederatedIdentity,
  SimCognitoIdentityClaim,
} from "./sim-cognito-federated-identity.js";

/**
 * The most identities `AdminLinkProviderForUser` links to one user.
 */
const maxLinkedIdentities = 5;

interface SimCognitoUserIdentitiesProperties {
  /** The identity a federated user was created for, if it was. */
  readonly primary: SimCognitoFederatedIdentity | undefined;

  /** Tells the user it has changed. */
  readonly changed: () => void;
}

/**
 * The external identities a user signs in with.
 *
 * A federated user has the one it was created for. `AdminLinkProviderForUser`
 * adds more, to a local user or a federated one, and each is a way of signing
 * in as that user. Cognito reports them all together, in the `identities`
 * attribute as JSON and in the id token's `identities` claim as an array. A
 * local user with none has neither.
 */
export class SimCognitoUserIdentities {
  public readonly primary: SimCognitoFederatedIdentity | undefined;

  private readonly links: SimCognitoFederatedIdentity[] = [];
  private readonly changed: () => void;

  constructor(properties: SimCognitoUserIdentitiesProperties) {
    this.primary = properties.primary;
    this.changed = properties.changed;
  }

  /** Every identity, the primary one first and then in the order linked. */
  get all(): readonly SimCognitoFederatedIdentity[] {
    if (this.primary === undefined) {
      return this.links;
    }

    return [this.primary, ...this.links];
  }

  /** Whether the provider signs in as this user by this subject. */
  holds(providerName: string, userId: string): boolean {
    return this.all.some((identity) => identity.isFor(providerName, userId));
  }

  /**
   * Link another identity, so its provider signs in as this user.
   *
   * Cognito links one identity per provider to a user, and at most five in
   * all. The type of the error for a second identity from one provider is not
   * documented, and is `InvalidParameterException` here.
   */
  link(identity: SimCognitoFederatedIdentity, username: string): void {
    if (this.all.some((held) => held.providerName === identity.providerName)) {
      throw new SimCognitoInvalidParameterException(
        `User ${username} is already linked to an identity from ` +
          `${identity.providerName}. Cognito links one identity per provider ` +
          `to a user.`,
      );
    }

    if (this.links.length >= maxLinkedIdentities) {
      throw new SimCognitoLimitExceededException(
        `User ${username} already has ${String(maxLinkedIdentities)} linked ` +
          `identities, which is the most Cognito links to one user.`,
      );
    }

    this.links.push(identity);
    this.changed();
  }

  /** The identities as the id token's `identities` claim carries them. */
  claims(): readonly SimCognitoIdentityClaim[] {
    return this.all.map((identity) => identity.toClaim());
  }

  /**
   * The `identities` attribute, as the one entry a described user carries it
   * in, or none for a user with no identities.
   *
   * The attribute is a JSON string holding what the token claim holds.
   */
  attributes(): readonly SimCognitoAttributeType[] {
    if (this.all.length === 0) {
      return [];
    }

    return [{ Name: "identities", Value: JSON.stringify(this.claims()) }];
  }
}
