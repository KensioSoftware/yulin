import { SimCloudWatchInvalidParameterValueException } from "../../error/sim-cloudwatch.error.js";

/**
 * Refuse a metric math expression, saying what is wrong with it.
 */
export function simCloudWatchMathError(
  reason: string,
): SimCloudWatchInvalidParameterValueException {
  return new SimCloudWatchInvalidParameterValueException(
    `The metric math expression is not valid. ${reason}`,
  );
}
