import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";

/**
 * How long a metric's name or namespace may be, and its value.
 */
const maximumIdentityLength = 255;
const maximumValueLength = 100;

/**
 * Read a metric's name or namespace, neither of which may hold `:`, `*` or `$`.
 */
export function simLogsMetricIdentityField(
  name: string,
  value: string | undefined,
): string {
  const read = requiredTransformationField(name, value, maximumIdentityLength);

  if (/[:*$]/.test(read)) {
    throw new SimLogsInvalidParameterException(
      `1 validation error detected: Value '${read}' at ` +
        `'metricTransformations.member.${name}' failed to satisfy ` +
        `constraint: Member must satisfy regular expression pattern: [^:*$]*`,
    );
  }

  return read;
}

/**
 * Read the value a transformation publishes, as the text it is given in.
 */
export function simLogsMetricValueField(value: string | undefined): string {
  return requiredTransformationField("metricValue", value, maximumValueLength);
}

/**
 * Read a transformation field the API requires.
 */
function requiredTransformationField(
  name: string,
  value: string | undefined,
  maximumLength: number,
): string {
  if (value === undefined || value.length === 0) {
    throw new SimLogsInvalidParameterException(
      `1 validation error detected: Value at ` +
        `'metricTransformations.member.${name}' failed to satisfy ` +
        `constraint: Member must not be null`,
    );
  }

  if (value.length > maximumLength) {
    throw new SimLogsInvalidParameterException(
      `1 validation error detected: Value at ` +
        `'metricTransformations.member.${name}' failed to satisfy ` +
        `constraint: Member must have length less than or equal to ` +
        `${maximumLength}`,
    );
  }

  return value;
}
