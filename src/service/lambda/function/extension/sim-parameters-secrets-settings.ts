import { SimLambdaRuntimeError } from "../../error/sim-lambda-runtime.error.js";

interface WholeNumberSetting {
  readonly name: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly standard: number;
}

/**
 * The settings the extension reads from the function's environment variables.
 *
 * AWS does not document what the extension does with a value outside the range
 * it documents. One is refused here as the extension starts, which fails the
 * invocation, so that a test does not pass on a guess.
 *
 * https://docs.aws.amazon.com/systems-manager/latest/userguide/ps-integration-lambda-extensions.html
 */
export class SimParametersSecretsSettings {
  readonly httpPort: number;
  /** The most items the cache holds, which is none where it is disabled. */
  readonly cacheSize: number;
  readonly parameterTtlSeconds: number;
  readonly secretTtlSeconds: number;

  readonly #variables: ReadonlyMap<string, string>;

  constructor(variables: ReadonlyMap<string, string>) {
    this.#variables = variables;
    this.httpPort = this.#wholeNumber({
      name: "PARAMETERS_SECRETS_EXTENSION_HTTP_PORT",
      minimum: 1,
      maximum: 65_535,
      standard: 2773,
    });
    const cacheSize = this.#wholeNumber({
      name: "PARAMETERS_SECRETS_EXTENSION_CACHE_SIZE",
      minimum: 0,
      maximum: 1000,
      standard: 1000,
    });
    this.cacheSize = this.#cacheEnabled() ? cacheSize : 0;
    this.parameterTtlSeconds = this.#ttl("SSM_PARAMETER_STORE_TTL");
    this.secretTtlSeconds = this.#ttl("SECRETS_MANAGER_TTL");
  }

  #ttl(name: string): number {
    return this.#wholeNumber({
      name,
      minimum: 0,
      maximum: 300,
      standard: 300,
    });
  }

  /**
   * Whether the cache is on. AWS documents `TRUE` and `FALSE`, and the CDK
   * writes them in lower case.
   */
  #cacheEnabled(): boolean {
    const name = "PARAMETERS_SECRETS_EXTENSION_CACHE_ENABLED";
    const value = this.#variables.get(name) ?? "TRUE";

    switch (value.toUpperCase()) {
      case "TRUE": {
        return true;
      }
      case "FALSE": {
        return false;
      }
      default: {
        throw invalidSetting(name, value, "TRUE or FALSE");
      }
    }
  }

  #wholeNumber(setting: WholeNumberSetting): number {
    const { name, minimum, maximum, standard } = setting;
    const value = this.#variables.get(name);

    if (value === undefined) {
      return standard;
    }

    const number = Number(value);
    if (!/^\d+$/.test(value) || number < minimum || number > maximum) {
      throw invalidSetting(
        name,
        value,
        `a whole number from ${String(minimum)} to ${String(maximum)}`,
      );
    }

    return number;
  }
}

function invalidSetting(
  name: string,
  value: string,
  expected: string,
): SimLambdaRuntimeError {
  return new SimLambdaRuntimeError(
    "Extension.ConfigInvalid",
    `The AWS Parameters and Secrets Lambda extension takes ${expected} for ` +
      `${name}, and the function declares "${value}"`,
  );
}
