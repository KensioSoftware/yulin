import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoAttributeType } from "../../user-pool/user/sim-cognito-user-attributes.js";
import type { SimCognitoUser } from "../../user-pool/user/sim-cognito-user.js";

interface SimCognitoContactChangeProperties {
  readonly name: string;
  readonly pool: SimCognitoUserPool;
  readonly user: SimCognitoUser;
  readonly requested: readonly SimCognitoAttributeType[];
}

/**
 * What an attribute update does to one of the two attributes Cognito can
 * verify, which are the email address and the phone number.
 */
export class SimCognitoContactChange {
  public readonly name: string;
  private readonly pool: SimCognitoUserPool;
  private readonly user: SimCognitoUser;

  /** The new value, where the request changes it to one. */
  private readonly value: string | undefined;

  /** Whether a blank value in the request deletes the attribute. */
  private readonly cleared: boolean;

  /** Whether the request itself says the attribute is verified. */
  private readonly declaredVerified: boolean;

  /** Whether the request mentions the attribute's verified flag at all. */
  private readonly declaresFlag: boolean;

  constructor(properties: SimCognitoContactChangeProperties) {
    const { name, requested, user } = properties;
    const valueOf = (attribute: string): string | undefined =>
      requested.findLast((each) => each.Name === attribute)?.Value;
    const value = valueOf(name);
    const flag = valueOf(`${name}_verified`);

    this.name = name;
    this.pool = properties.pool;
    this.user = user;
    this.value = [user.attributeValues.get(name), ""].includes(value)
      ? undefined
      : value;
    this.cleared = value === "";
    this.declaredVerified = flag === "true";
    this.declaresFlag = flag !== undefined;
  }

  /**
   * Whether the pool keeps the original value until the new one is verified.
   */
  get isHeld(): boolean {
    return (
      this.value !== undefined &&
      !this.declaredVerified &&
      this.pool.settings.attributeUpdates.keepsOriginal(this.name)
    );
  }

  /**
   * The attributes to write along with the ones the request named.
   *
   * A changed value starts unverified. A request declaring the attribute
   * verified without a new value settles the one the pool was holding.
   */
  settled(): readonly SimCognitoAttributeType[] {
    if (this.value === undefined) {
      const pending = this.user.verification.pendingValue(this.name);

      return pending !== undefined && this.declaredVerified
        ? [{ Name: this.name, Value: pending }]
        : [];
    }

    return this.isHeld || this.declaresFlag
      ? []
      : [{ Name: `${this.name}_verified`, Value: "false" }];
  }

  /**
   * The value the user has to verify, or nothing where the pool asks for no
   * verification.
   */
  toVerify(): string | undefined {
    const { verification } = this.user;

    if (this.value !== undefined || this.declaredVerified || this.cleared) {
      verification.forget(this.name);
    }

    if (this.value === undefined || this.declaredVerified) {
      return undefined;
    }

    if (this.isHeld) {
      verification.hold(this.name, this.value);

      return this.value;
    }

    return this.pool.settings.autoVerifiedAttributes.names.includes(this.name)
      ? this.value
      : undefined;
  }
}
