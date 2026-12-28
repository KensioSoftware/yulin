import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import type { SimLogsFilterPattern } from "../event/sim-logs-filter-pattern.js";
import type { SimLogsMetricDimension } from "./sim-logs-metric-datapoint.js";
import { isSimLogsFieldReference } from "./sim-logs-metric-field-reference.js";

/**
 * How many dimensions real CloudWatch Logs allows on one transformation.
 */
export const simLogsMaximumMetricDimensions = 3;

/**
 * Refuse dimensions a filter pattern could give no values for.
 *
 * CloudWatch Logs takes dimensions with a JSON or space-delimited pattern
 * only, and a dimension's value names the field to read. A literal such as
 * `orders` names no field.
 */
export function refuseUnreadableDimensions(
  dimensions: readonly SimLogsMetricDimension[],
  pattern: SimLogsFilterPattern,
): void {
  if (dimensions.length > simLogsMaximumMetricDimensions) {
    throw new SimLogsInvalidParameterException(
      `A metric filter transformation may have at most ` +
        `${simLogsMaximumMetricDimensions} dimensions.`,
    );
  }

  if (dimensions.length > 0 && pattern.syntax === "text") {
    throw new SimLogsInvalidParameterException(
      "A metric filter transformation may have dimensions only where the " +
        "filter pattern is a JSON or space-delimited one.",
    );
  }

  for (const { name, value } of dimensions) {
    if (!isSimLogsFieldReference(value)) {
      throw new SimLogsInvalidParameterException(
        `Invalid dimension ${name}: ${value} has to name a field of the log ` +
          `event, such as $.eventType or $server.`,
      );
    }

    pattern.checkReference(value);
  }
}
