import { SimSecretsManagerInvalidParameterException } from "../error/sim-secrets-manager.error.js";

/**
 * Refuse request inputs this simulation has no behaviour for, naming the
 * first one the request sets.
 */
export function refuseUnsimulatedSecretsManagerInput(
  operation: string,
  input: object,
  names: readonly string[],
): void {
  const supplied = new Map<string, unknown>(Object.entries(input));
  const refused = names.find((name) => supplied.get(name) !== undefined);

  if (refused !== undefined) {
    throw new SimSecretsManagerInvalidParameterException(
      `${operation} ${refused} is not simulated`,
    );
  }
}
