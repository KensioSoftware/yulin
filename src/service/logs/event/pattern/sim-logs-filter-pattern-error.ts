import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";

/**
 * The error CloudWatch Logs reports a filter pattern it cannot read with.
 *
 * Real CloudWatch Logs answers with "Invalid filter pattern" and stops there.
 * The reason after it is Yulin's own.
 */
export function simLogsInvalidFilterPattern(
  reason: string,
): SimLogsInvalidParameterException {
  return new SimLogsInvalidParameterException(
    `Invalid filter pattern: ${reason}`,
  );
}
