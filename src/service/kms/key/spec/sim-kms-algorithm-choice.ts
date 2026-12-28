import {
  SimKmsInvalidKeyUsageException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";

interface SimKmsAlgorithmChoiceProperties {
  readonly keySpecName: string;
  readonly keyUsage: string;

  /**
   * The request parameter naming the algorithm, such as `SigningAlgorithm`.
   */
  readonly parameterName: string;

  /**
   * What the algorithm would do, for a refusal by a key that cannot do it.
   */
  readonly purpose: string;

  readonly algorithmNames: readonly string[];
}

/**
 * Resolves the algorithm a cryptographic request names against the ones a key
 * offers.
 *
 * AWS requires the algorithm on every signing and MAC request. Leaving it out
 * is a malformed request, where naming one the key does not have is a request
 * the key's type cannot answer.
 */
export class SimKmsAlgorithmChoice {
  constructor(private readonly properties: SimKmsAlgorithmChoiceProperties) {}

  /**
   * The algorithm name asked for, or a refusal.
   */
  require(algorithmName: string | undefined): string {
    const { keySpecName, keyUsage, parameterName, purpose, algorithmNames } =
      this.properties;

    if (algorithmNames.length === 0) {
      throw new SimKmsInvalidKeyUsageException(
        `A ${keySpecName} key cannot ${purpose}: its KeyUsage is ${keyUsage}`,
      );
    }

    if (algorithmName === undefined) {
      throw new SimKmsValidationException(
        `${parameterName} is required, and must be one of ${algorithmNames.join(", ")}`,
      );
    }

    if (!algorithmNames.includes(algorithmName)) {
      throw new SimKmsInvalidKeyUsageException(
        `${parameterName} '${algorithmName}' is not valid for a ${keySpecName} key: use one of ${algorithmNames.join(", ")}`,
      );
    }

    return algorithmName;
  }
}
