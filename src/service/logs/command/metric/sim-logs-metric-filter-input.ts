import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import type { SimLogsMetricDimension } from "../../metric/sim-logs-metric-datapoint.js";
import { SimLogsMetricTransformation } from "../../metric/sim-logs-metric-transformation.js";
import {
  simLogsMetricIdentityField,
  simLogsMetricValueField,
} from "./sim-logs-metric-transformation-fields.js";
import type { SimLogsMetricTransformationInput } from "./metric-filter.command.js";

/**
 * How many transformations real CloudWatch Logs allows on one metric filter.
 *
 * One. The field is a list because the API has always shaped it that way, and
 * an account refuses a second entry.
 */
const maximumTransformations = 1;

/**
 * Read the transformations a metric filter publishes through.
 */
export function requiredSimLogsMetricTransformations(
  transformations?: readonly SimLogsMetricTransformationInput[],
): readonly SimLogsMetricTransformation[] {
  if (transformations === undefined || transformations.length === 0) {
    throw new SimLogsInvalidParameterException(
      "1 validation error detected: Value at 'metricTransformations' failed " +
        "to satisfy constraint: Member must not be null",
    );
  }

  if (transformations.length > maximumTransformations) {
    throw new SimLogsInvalidParameterException(
      `1 validation error detected: Value at 'metricTransformations' failed ` +
        `to satisfy constraint: Member must have length less than or equal ` +
        `to ${maximumTransformations}`,
    );
  }

  return transformations.map((transformation) =>
    metricTransformation(transformation),
  );
}

/**
 * Read one transformation, refusing what real CloudWatch Logs refuses.
 */
function metricTransformation(
  input: SimLogsMetricTransformationInput,
): SimLogsMetricTransformation {
  return new SimLogsMetricTransformation({
    metricNamespace: simLogsMetricIdentityField(
      "metricNamespace",
      input.metricNamespace,
    ),
    metricName: simLogsMetricIdentityField("metricName", input.metricName),
    metricValue: simLogsMetricValueField(input.metricValue),
    defaultValue: input.defaultValue,
    unit: input.unit,
    dimensions: metricDimensions(input.dimensions),
  });
}

/**
 * Read a transformation's dimensions from the map the SDK carries them in.
 */
function metricDimensions(
  dimensions: Readonly<Record<string, string>> | undefined,
): readonly SimLogsMetricDimension[] {
  return Object.entries(dimensions ?? {}).map(([name, value]) => ({
    name,
    value,
  }));
}
