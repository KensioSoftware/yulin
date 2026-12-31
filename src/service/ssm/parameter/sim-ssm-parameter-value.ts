import { SimSsmValidationException } from "../error/sim-ssm.error.js";

/**
 * A value that names another parameter in double brackets, which Parameter
 * Store refuses to store.
 *
 * A CloudFormation dynamic reference this simulation has no resolver for is
 * let through. The stack holding it deploys with the reference as written.
 */
const nestedParameter = /\{\{(?!resolve:)[\s\S]*\}\}/v;

/**
 * The value held by one version of a simulated parameter, as it is stored.
 *
 * A `StringList` value is a single comma-separated string here, as it is on
 * real Parameter Store. It is stored and returned that way rather than split
 * into an array, so handler code that splits it on commas is exercising the
 * same shape it would get from AWS.
 *
 * A `SecureString` value is stored as the base64 ciphertext KMS produced,
 * which is what a read without `WithDecryption` returns. The size limit of
 * a tier applies to the plaintext a request submitted.
 */
export class SimSsmParameterValue {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value a request submitted.
   */
  static submitted(value: string | undefined): SimSsmParameterValue {
    if (value === undefined || value === "") {
      throw new SimSsmValidationException(
        "A parameter Value is required and cannot be empty",
      );
    }

    if (nestedParameter.test(value)) {
      throw new SimSsmValidationException(
        'Parameter value can\'t nest another parameter. Do not use "{{}}" in ' +
          "the value.",
      );
    }

    return new SimSsmParameterValue(value);
  }

  /**
   * The stored form of an encrypted value.
   *
   * This is longer than the plaintext it came from. Parameter Store measures
   * the plaintext.
   */
  static encrypted(ciphertext: string): SimSsmParameterValue {
    return new SimSsmParameterValue(ciphertext);
  }
}
