import { SimCloudWatchInvalidParameterCombinationException } from "../../error/sim-cloudwatch.error.js";
import type {
  SimCloudWatchAggregate,
  SimCloudWatchDatapoint,
} from "../../metric/sim-cloudwatch-datapoint.js";
import { simCloudWatchPeriodAggregates } from "../../metric/sim-cloudwatch-period.js";
import type { SimCloudWatchStat } from "../../metric/sim-cloudwatch-stat.js";
import type { SimCloudWatchDatapointDetail } from "./query.command.js";

/**
 * How many datapoints real CloudWatch returns from one GetMetricStatistics.
 */
const maximumDatapoints = 1440;

const millisecondsPerSecond = 1000;

/**
 * Report one datapoint per period holding observations, earliest first.
 *
 * Real CloudWatch returns datapoints in no particular order. Ordering them
 * here is something that contract allows, and something a test reading the
 * third period of five needs.
 */
export function simCloudWatchStatisticDatapoints(
  datapoints: readonly SimCloudWatchDatapoint[],
  period: number,
  statistics: readonly SimCloudWatchStat[],
): readonly SimCloudWatchDatapointDetail[] {
  return simCloudWatchPeriodAggregates(datapoints, period)
    .entries()
    .flatMap(([start, aggregate]) => detail(start, aggregate, statistics))
    .toArray();
}

/**
 * Refuse a window and period that between them cover more periods than one
 * response can report.
 */
export function refuseTooManySimCloudWatchPeriods(
  milliseconds: number,
  period: number,
): void {
  const periods = milliseconds / (period * millisecondsPerSecond);

  if (periods > maximumDatapoints) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      `The requested time range covers ${Math.ceil(periods)} periods of ` +
        `${period} seconds, and at most ${maximumDatapoints} datapoints can ` +
        `be returned. Ask for a shorter range or a longer period.`,
    );
  }
}

/** A statistic that had a value to give. */
interface SimCloudWatchReadStat {
  readonly stat: SimCloudWatchStat;
  readonly value: number;
}

/**
 * What one period reports, which is only the statistics that were asked for.
 *
 * A period that can answer none of them has no datapoint. That happens to a
 * percentile of a period holding a statistic set.
 */
function detail(
  start: number,
  aggregate: SimCloudWatchAggregate,
  statistics: readonly SimCloudWatchStat[],
): readonly SimCloudWatchDatapointDetail[] {
  const values = statistics
    .map((stat) => ({ stat, value: stat.read(aggregate) }))
    .filter((read): read is SimCloudWatchReadStat => read.value !== undefined);
  const plain = values.filter(({ stat }) => !stat.isExtended);
  const extended = values.filter(({ stat }) => stat.isExtended);

  if (values.length === 0) {
    return [];
  }

  return [
    {
      Timestamp: new Date(start),
      Unit: aggregate.unit,
      ...byName(plain),
      ...(extended.length > 0 && { ExtendedStatistics: byName(extended) }),
    },
  ];
}

function byName(
  values: readonly SimCloudWatchReadStat[],
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    values.map(({ stat, value }) => [stat.name, value]),
  );
}
