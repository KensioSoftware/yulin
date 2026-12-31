import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import type { SimSsmParameterVersion } from "../../parameter/sim-ssm-parameter-version.js";
import type { SimSsmParameterHistory } from "./history.command.js";
import type {
  SimSsmParameterMetadata,
  SimSsmParameterOutput,
} from "./parameter.command.js";

/**
 * Converts a stored parameter into the shapes Parameter Store reports it in.
 *
 * GetParameter returns the value, DescribeParameters returns the metadata, and
 * GetParameterHistory returns both for each version. Building them here keeps
 * them agreeing about everything they share.
 */
export class SimSsmParameterView {
  /**
   * The parameter shape that carries a value.
   *
   * The reported value is passed in rather than read off the version, because
   * a SecureString reads back as its ciphertext or its plaintext depending on
   * whether the request asked for decryption.
   *
   * `Selector` is only reported when the request asked for a version or a
   * label, as real Parameter Store only reports it then.
   */
  value(
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
    reportedValue: string,
    selector?: string,
  ): SimSsmParameterOutput {
    return {
      ARN: parameter.arn.value,
      Name: parameter.name.value,
      Type: parameter.type.value,
      Value: reportedValue,
      Version: version.version,
      DataType: version.dataType,
      LastModifiedDate: version.lastModifiedDate,
      Selector: selector,
    };
  }

  /**
   * The parameter shape that carries no value.
   */
  metadata(parameter: SimSsmParameter): SimSsmParameterMetadata {
    return {
      ARN: parameter.arn.value,
      ...this.described(parameter, parameter.currentVersion),
    };
  }

  /**
   * One version in a parameter's history, with its value and its labels.
   */
  history(
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
    reportedValue: string,
  ): SimSsmParameterHistory {
    return {
      ...this.described(parameter, version),
      Labels: parameter.labels.of(version.version),
      Value: reportedValue,
    };
  }

  /**
   * What the metadata and the history both say about a version.
   */
  private described(
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
  ): Omit<SimSsmParameterMetadata, "ARN"> {
    return {
      AllowedPattern: version.allowedPattern,
      Name: parameter.name.value,
      Type: parameter.type.value,
      Version: version.version,
      DataType: version.dataType,
      Description: version.description,
      KeyId: version.keyId,
      LastModifiedDate: version.lastModifiedDate,
      LastModifiedUser: version.lastModifiedUser,
      Policies: version.policies.map((policy) => ({
        PolicyStatus: policy.status,
        PolicyText: policy.text,
        PolicyType: policy.type,
      })),
      Tier: version.tier,
    };
  }
}
