import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";

/**
 * The character real CloudWatch Logs reads as naming a field of the log event
 * rather than as part of a literal.
 *
 * `$1` and `$bytes` name fields of a space-delimited event, and `$.level` a
 * JSON property.
 */
const eventFieldPrefix = "$";

/**
 * Whether a transformation's value names a field of the log event.
 */
export function isSimLogsFieldReference(value: string): boolean {
  return value.startsWith(eventFieldPrefix);
}

/**
 * Read text as the number a metric publishes, where it is one.
 */
export function simLogsMetricNumber(
  text: string | undefined,
): number | undefined {
  if (text === undefined || text.trim() === "") {
    return undefined;
  }

  const value = Number(text);

  if (!Number.isFinite(value)) {
    return undefined;
  }

  return value;
}

/**
 * Refuse a metric value that is neither a number nor a field reference.
 */
export function refuseUnreadableMetricValue(metricValue: string): void {
  if (
    !isSimLogsFieldReference(metricValue) &&
    simLogsMetricNumber(metricValue) === undefined
  ) {
    throw new SimLogsInvalidParameterException(
      `Invalid metric value ${metricValue}: a metricValue must be a number or ` +
        `a reference to a field of the log event.`,
    );
  }
}
