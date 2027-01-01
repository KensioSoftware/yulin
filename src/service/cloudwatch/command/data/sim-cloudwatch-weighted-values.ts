import {
  refuseSimCloudWatchValuesShape,
  requiredSimCloudWatchCount,
  requiredSimCloudWatchMetricValue,
} from "./sim-cloudwatch-metric-value.js";
import type { SimCloudWatchObservation } from "./sim-cloudwatch-observation.js";

/**
 * Read a datum stating measurements and how often each of them was seen.
 *
 * They collapse into one observation, which keeps the values beside its totals
 * for the percentiles that need them.
 */
export function readSimCloudWatchValues(
  values: readonly number[] | undefined,
  counts: readonly number[] | undefined,
): SimCloudWatchObservation {
  const measured = values ?? [];

  refuseSimCloudWatchValuesShape(measured, counts);

  const samples = measured.map((value, index) => ({
    value: requiredSimCloudWatchMetricValue("Values", value),
    count: requiredSimCloudWatchCount("Counts", counts?.at(index) ?? 1),
  }));
  const seen = samples.map((sample) => sample.value);

  return {
    sampleCount: samples.reduce((total, { count }) => total + count, 0),
    sum: samples.reduce((total, { value, count }) => total + value * count, 0),
    minimum: Math.min(...seen),
    maximum: Math.max(...seen),
    samples,
  };
}
