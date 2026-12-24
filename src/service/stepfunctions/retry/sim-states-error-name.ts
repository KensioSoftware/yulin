import {
  isSimStatesTimeoutNamed,
  simStatesHeartbeatTimeoutError,
  simStatesTimeoutError,
} from "./sim-states-timeout-error.js";

/**
 * The name that matches whatever a state failed with.
 */
export const simStatesAllErrors = "States.ALL";

/**
 * The failure a state that could not run on the data it was given ends with.
 *
 * Real Step Functions neither retries nor catches this one, whatever a retrier
 * names, and neither does this.
 */
export const simStatesRuntimeError = "States.Runtime";

/**
 * The failure a `Parallel` state one of whose branches failed ends with.
 */
export const simStatesBranchFailedError = "States.BranchFailed";

/**
 * The failure a state whose output is larger than Step Functions carries ends
 * with.
 */
export const simStatesDataLimitError = "States.DataLimitExceeded";

/**
 * The name that matches any failure but a timeout.
 */
export const simStatesTaskFailedError = "States.TaskFailed";

/**
 * Whether one retrier's or catcher's `ErrorEquals` names an error.
 *
 * An entry matches the error it names. Two names are wildcards. `States.ALL`
 * matches anything but an output over the size limit, and `States.TaskFailed`
 * matches what `States.ALL` does except for a timeout. Nothing matches
 * `States.Runtime`.
 *
 * https://docs.aws.amazon.com/step-functions/latest/dg/concepts-error-handling.html
 */
export function simStatesErrorMatches(
  errorEquals: readonly string[],
  error: string,
): boolean {
  if (error === simStatesRuntimeError) {
    return false;
  }

  return errorEquals.some(
    (named) =>
      named === error ||
      isSimStatesTimeoutNamed(named, error) ||
      wildcardMatches(named, error),
  );
}

/**
 * Whether a name is one of the two wildcards, and covers an error.
 */
function wildcardMatches(named: string, error: string): boolean {
  if (error === simStatesDataLimitError) {
    return false;
  }

  return (
    named === simStatesAllErrors ||
    (named === simStatesTaskFailedError && !isTimeout(error))
  );
}

function isTimeout(error: string): boolean {
  return (
    error === simStatesTimeoutError || error === simStatesHeartbeatTimeoutError
  );
}
