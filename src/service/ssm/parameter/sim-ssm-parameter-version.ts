import type { SimSsmParameterPolicy } from "./policy/sim-ssm-parameter-policy.js";
import type { SimSsmParameterValue } from "./sim-ssm-parameter-value.js";
import type { SimSsmParameterTierName } from "./tier/sim-ssm-parameter-tier.js";

/**
 * The data type of a parameter whose write names none, which validates
 * nothing.
 */
export const ssmTextDataType = "text";

/**
 * The details one stored version of a parameter records, beyond its value.
 */
export interface SimSsmParameterVersionDetails {
  readonly description?: string | undefined;
  readonly dataType?: string | undefined;
  readonly lastModifiedUser?: string | undefined;

  /**
   * The KMS key a SecureString value was encrypted under, as the write named
   * it. Undefined for the types that are stored in the clear.
   */
  readonly keyId?: string | undefined;
  readonly tier?: SimSsmParameterTierName | undefined;
  readonly allowedPattern?: string | undefined;
  readonly policies?: readonly SimSsmParameterPolicy[] | undefined;
}

interface SimSsmParameterVersionProperties extends SimSsmParameterVersionDetails {
  readonly version: number;
  readonly value: SimSsmParameterValue;
  readonly lastModifiedDate: Date;
}

/**
 * One version of a simulated parameter.
 *
 * Every write makes a new version rather than replacing the value, because
 * that is what makes the `name:version` selector mean anything: a caller can
 * still read what the parameter said two deployments ago.
 */
export class SimSsmParameterVersion {
  public readonly version: number;
  public readonly value: SimSsmParameterValue;
  public readonly lastModifiedDate: Date;
  public readonly lastModifiedUser: string | undefined;
  public readonly description: string | undefined;
  public readonly keyId: string | undefined;
  public readonly dataType: string;
  public readonly tier: SimSsmParameterTierName;
  public readonly allowedPattern: string | undefined;
  public readonly policies: readonly SimSsmParameterPolicy[];

  constructor(properties: SimSsmParameterVersionProperties) {
    this.version = properties.version;
    this.value = properties.value;
    this.lastModifiedDate = properties.lastModifiedDate;
    this.lastModifiedUser = properties.lastModifiedUser;
    this.description = properties.description;
    this.keyId = properties.keyId;
    this.dataType = properties.dataType ?? ssmTextDataType;
    this.tier = properties.tier ?? "Standard";
    this.allowedPattern = properties.allowedPattern;
    this.policies = properties.policies ?? [];
  }
}
