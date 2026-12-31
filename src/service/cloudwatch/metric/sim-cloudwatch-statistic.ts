import { SimCloudWatchInvalidParameterValueException } from "../error/sim-cloudwatch.error.js";
import type { SimCloudWatchAggregate } from "./sim-cloudwatch-datapoint.js";

/**
 * The statistics CloudWatch can answer from any stored metric.
 *
 * Percentiles and the other extended statistics need the individual values
 * behind a period and are read in `sim-cloudwatch-extended-statistic.ts`.
 */
export const simCloudWatchStatistics = [
  "SampleCount",
  "Average",
  "Sum",
  "Minimum",
  "Maximum",
] as const;

export type SimCloudWatchStatistic = (typeof simCloudWatchStatistics)[number];

/**
 * Find a plain statistic by name.
 */
export function findSimCloudWatchStatistic(
  statistic: string,
): SimCloudWatchStatistic | undefined {
  return simCloudWatchStatistics.find((one) => one === statistic);
}

/**
 * Read a statistic name, refusing one that is not a plain statistic.
 */
export function requiredSimCloudWatchStatistic(
  statistic: string,
): SimCloudWatchStatistic {
  const found = findSimCloudWatchStatistic(statistic);

  if (found === undefined) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The statistic ${statistic} must be one of ` +
        `${simCloudWatchStatistics.join(", ")}. A percentile or other ` +
        `extended statistic goes in ExtendedStatistic.`,
    );
  }

  return found;
}

/**
 * Read one statistic out of a period's combined observations.
 */
export function simCloudWatchStatisticValue(
  aggregate: SimCloudWatchAggregate,
  statistic: SimCloudWatchStatistic,
): number {
  switch (statistic) {
    case "SampleCount": {
      return aggregate.sampleCount;
    }
    case "Average": {
      return aggregate.average;
    }
    case "Sum": {
      return aggregate.sum;
    }
    case "Minimum": {
      return aggregate.minimum;
    }
    case "Maximum": {
      return aggregate.maximum;
    }
  }
}
