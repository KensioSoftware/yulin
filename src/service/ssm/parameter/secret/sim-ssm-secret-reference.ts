import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import { SimSsmParameterName } from "../sim-ssm-parameter-name.js";
import type { SimSsmParameterSelector } from "../sim-ssm-parameter-selector.js";

const referencePrefix = "aws/reference/secretsmanager/";
const versionStagePattern = /^[\w.-]+$/;

/**
 * The shortest and longest a Secrets Manager version id may be.
 */
const minVersionIdLength = 32;
const maxVersionIdLength = 64;

/**
 * The version of a secret a reference asks for, as GetSecretValue takes it.
 */
export interface SimSsmSecretVersionSelection {
  readonly VersionId?: string;
  readonly VersionStage?: string;
}

/**
 * A Secrets Manager secret named through Parameter Store, as
 * `/aws/reference/secretsmanager/<secret-id>`.
 *
 * The secret id is everything after the prefix, so a secret whose own name
 * starts with a slash is referenced with two slashes in a row.
 */
export class SimSsmSecretReference {
  /**
   * The parameter name the reference is reported under, without its selector.
   */
  public readonly name: string;

  public readonly secretId: string;

  /**
   * The selector as Parameter Store reports it back, such as `:AWSCURRENT`.
   */
  public readonly selector: string | undefined;

  private constructor(resource: string, selector: string | undefined) {
    this.name = `/${resource}`;
    this.secretId = resource.slice(referencePrefix.length);
    this.selector = selector;
  }

  /**
   * The secret a requested name refers to, or undefined where the name is an
   * ordinary parameter's.
   */
  static in(
    selector: SimSsmParameterSelector,
  ): SimSsmSecretReference | undefined {
    const resource = SimSsmParameterName.resourceFor(selector.name);

    if (
      !resource.startsWith(referencePrefix) ||
      resource.length === referencePrefix.length
    ) {
      return undefined;
    }

    return new SimSsmSecretReference(resource, selector.selector);
  }

  /**
   * The version the selector names, or neither field where there is none.
   *
   * One selector position carries both version ids and staging labels. The
   * AWS documentation does not say how they are told apart. A selector as long
   * as a version id is read as one here.
   */
  versionSelection(): SimSsmSecretVersionSelection {
    if (this.selector === undefined) {
      return {};
    }

    const selected = this.selector.slice(1);

    if (!versionStagePattern.test(selected)) {
      throw new SimSsmValidationException(
        `'${selected}' in the reference to secret '${this.secretId}' is not a ` +
          `version id or a staging label. A staging label in a reference may ` +
          `hold only letters, digits and the characters .-_`,
      );
    }

    if (
      selected.length >= minVersionIdLength &&
      selected.length <= maxVersionIdLength
    ) {
      return { VersionId: selected };
    }

    return { VersionStage: selected };
  }
}
