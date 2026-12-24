import { SimStatesValidationError } from "../error/sim-states-task-token.error.js";

const maximumErrorLength = 256;
const maximumCauseLength = 32_768;

/**
 * Check the lengths of the `error` and `cause` a caller ends something with.
 */
export function checkSimStatesFailureFields(fields: {
  readonly error?: string | undefined;
  readonly cause?: string | undefined;
}): void {
  checkLength("error", fields.error, maximumErrorLength);
  checkLength("cause", fields.cause, maximumCauseLength);
}

function checkLength(
  field: string,
  value: string | undefined,
  maximum: number,
): void {
  if (value !== undefined && value.length > maximum) {
    throw new SimStatesValidationError(
      `The ${field} is ${String(value.length)} characters long. It takes up ` +
        `to ${String(maximum)}.`,
    );
  }
}
