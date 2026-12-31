import type { SimAwsTagInput } from "../../aws/tag/sim-aws-resource-tags.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimSsmParameterVersionNotFound } from "../error/sim-ssm.error.js";
import { SimSsmParameterMaxVersionLimitExceeded } from "../error/sim-ssm-version.error.js";
import { SimSsmParameterLabels } from "./label/sim-ssm-parameter-labels.js";
import { SimSsmParameterArn } from "./sim-ssm-parameter-arn.js";
import { simSsmParameterTags } from "./sim-ssm-parameter-tags.js";
import type { SimSsmParameterName } from "./sim-ssm-parameter-name.js";
import type { SimSsmParameterType } from "./sim-ssm-parameter-type.js";
import type { SimSsmParameterValue } from "./sim-ssm-parameter-value.js";
import {
  SimSsmParameterVersion,
  type SimSsmParameterVersionDetails,
} from "./sim-ssm-parameter-version.js";

/**
 * The most versions of one parameter Parameter Store keeps.
 */
const maxVersions = 100;

interface SimSsmParameterProperties {
  readonly name: SimSsmParameterName;
  readonly type: SimSsmParameterType;
  readonly accountRegionScope: SimAwsAccountRegionScope;

  /**
   * The tags the parameter is created with.
   */
  readonly tags?: SimAwsTagInput | undefined;
}

/**
 * One simulated parameter and its versions.
 *
 * The type belongs to the parameter rather than to a version because real
 * Parameter Store refuses to change it: a `String` parameter cannot be
 * overwritten as a `StringList`, and the caller has to delete it and make a
 * new one.
 */
export class SimSsmParameter {
  public readonly name: SimSsmParameterName;
  public readonly type: SimSsmParameterType;
  public readonly arn: SimSsmParameterArn;
  public readonly tags = simSsmParameterTags();
  public readonly labels = new SimSsmParameterLabels();

  private readonly versions = new Map<number, SimSsmParameterVersion>();
  private latest = 0;

  constructor(properties: SimSsmParameterProperties) {
    this.name = properties.name;
    this.type = properties.type;
    this.arn = new SimSsmParameterArn({
      resource: properties.name.resource,
      accountRegionScope: properties.accountRegionScope,
    });
    this.tags.apply(properties.tags ?? {});
  }

  /**
   * The version a request that names no version reads.
   */
  get currentVersion(): SimSsmParameterVersion {
    return this.versionNumbered(this.latest);
  }

  /**
   * Every version still kept, oldest first.
   */
  get history(): readonly SimSsmParameterVersion[] {
    return this.versions.values().toArray();
  }

  /**
   * Add a version holding a new value, and make it the current one.
   *
   * The hundred and first version drops the oldest one. A label holds the
   * version it is attached to, and the write fails while the oldest has one.
   */
  addVersion(
    value: SimSsmParameterValue,
    lastModifiedDate: Date,
    details: SimSsmParameterVersionDetails = {},
  ): SimSsmParameterVersion {
    this.dropOldestBeyondLimit();
    this.latest += 1;

    const version = new SimSsmParameterVersion({
      ...details,
      version: this.latest,
      value,
      lastModifiedDate,
    });

    this.versions.set(version.version, version);

    return version;
  }

  /**
   * Read one numbered version of this parameter, or refuse.
   */
  versionNumbered(version: number): SimSsmParameterVersion {
    const found = this.versions.get(version);

    if (found === undefined) {
      throw new SimSsmParameterVersionNotFound(
        `Parameter '${this.name.value}' has no version ${String(version)}`,
      );
    }

    return found;
  }

  private dropOldestBeyondLimit(): void {
    if (this.versions.size < maxVersions) {
      return;
    }

    const oldest = this.latest - maxVersions + 1;

    if (this.labels.of(oldest).length > 0) {
      throw new SimSsmParameterMaxVersionLimitExceeded(
        `You attempted to create a new version of ${this.name.value} by ` +
          `calling the PutParameter API with the overwrite flag. Version ` +
          `${String(oldest)}, the oldest version, can't be deleted because ` +
          `it has a label associated with it. Move the label to another ` +
          `version of the parameter, and try again.`,
      );
    }

    this.versions.delete(oldest);
  }
}
