import type { SimCloudWatchAggregate } from "./sim-cloudwatch-datapoint.js";
import { requiredSimCloudWatchExtendedStatistic } from "./sim-cloudwatch-extended-statistic.js";
import { simCloudWatchSamples } from "./sim-cloudwatch-samples.js";
import {
  findSimCloudWatchStatistic,
  simCloudWatchStatisticValue,
} from "./sim-cloudwatch-statistic.js";

/**
 * A statistic of either kind, as something that reads one period.
 *
 * A metric query's `Stat` takes a plain statistic and an extended one in the
 * same field.
 */
export interface SimCloudWatchStat {
  readonly name: string;
  readonly isExtended: boolean;

  /**
   * The statistic for one period, or undefined where the period cannot answer
   * it. That is the case for a percentile of a period holding a statistic set.
   */
  readonly read: (aggregate: SimCloudWatchAggregate) => number | undefined;
}

/**
 * Read a statistic of either kind by name.
 */
export function requiredSimCloudWatchStat(name: string): SimCloudWatchStat {
  const plain = findSimCloudWatchStatistic(name);

  if (plain !== undefined) {
    return {
      name,
      isExtended: false,
      read: (aggregate) => simCloudWatchStatisticValue(aggregate, plain),
    };
  }

  const extended = requiredSimCloudWatchExtendedStatistic(name);

  return {
    name,
    isExtended: true,
    read: (aggregate): number | undefined => {
      const samples = simCloudWatchSamples(aggregate.observations);

      return samples === undefined ? undefined : extended.read(samples);
    },
  };
}
