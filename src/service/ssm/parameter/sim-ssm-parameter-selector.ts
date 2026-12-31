import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import {
  SimSsmParameterVersionNotFound,
  SimSsmValidationException,
} from "../error/sim-ssm.error.js";
import type { SimSsmParameter } from "./sim-ssm-parameter.js";
import { simSsmParameterNameInArn } from "./sim-ssm-parameter-arn-name.js";
import type { SimSsmParameterVersion } from "./sim-ssm-parameter-version.js";

const versionNumberPattern = /^\d+$/;

/**
 * A parameter name as a request writes it, with an optional version or label
 * selector after a colon.
 *
 * A parameter name cannot contain a colon, so the first one separates the name
 * from the selector. `name:3` names a version and `name:release` names a
 * label, which is how real Parameter Store tells the two apart: a label may
 * not start with a digit.
 *
 * A read also takes the parameter's full ARN in place of its name. The
 * selector follows the ARN the way it follows a name.
 */
export class SimSsmParameterSelector {
  /**
   * The parameter name, without the selector.
   */
  public readonly name: string;

  /**
   * The selector as Parameter Store reports it back, such as `:3`.
   */
  public readonly selector: string | undefined;

  private readonly version: number | undefined;
  private readonly label: string | undefined;

  constructor(
    requestedName: string,
    accountRegionScope: SimAwsAccountRegionScope,
  ) {
    const named = simSsmParameterNameInArn(requestedName, accountRegionScope);
    const colonIndex = named.indexOf(":");

    if (colonIndex === -1) {
      this.name = named;
      return;
    }

    const selected = named.slice(colonIndex + 1);

    if (selected === "") {
      throw new SimSsmValidationException(
        `Parameter name '${requestedName}' ends in a colon with no version ` +
          `or label after it`,
      );
    }

    this.name = named.slice(0, colonIndex);
    this.selector = `:${selected}`;

    if (versionNumberPattern.test(selected)) {
      this.version = Number(selected);
    } else {
      this.label = selected;
    }
  }

  /**
   * The version of a parameter this selector names.
   *
   * A label attached to no version is reported as a missing parameter version.
   */
  versionOf(parameter: SimSsmParameter): SimSsmParameterVersion {
    if (this.label !== undefined) {
      return parameter.versionNumbered(this.labelledVersion(parameter));
    }

    if (this.version === undefined) {
      return parameter.currentVersion;
    }

    return parameter.versionNumbered(this.version);
  }

  private labelledVersion(parameter: SimSsmParameter): number {
    const label = String(this.label);
    const version = parameter.labels.versionFor(label);

    if (version === undefined) {
      throw new SimSsmParameterVersionNotFound(
        `Systems Manager could not find version ${label} of ${this.name}. ` +
          `Verify the version and try again.`,
      );
    }

    return version;
  }
}
