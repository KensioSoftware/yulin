import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
  SimCloudWatchUnsimulatedInputException,
} from "../error/sim-cloudwatch.error.js";
import {
  aggregateSimCloudWatchDatapoints,
  type SimCloudWatchAggregate,
  type SimCloudWatchDatapoint,
} from "./sim-cloudwatch-datapoint.js";

/**
 * The shortest period real CloudWatch offers a standard-resolution metric.
 */
export const simCloudWatchMinimumPeriodSeconds = 60;

/** The periods, in seconds, only a high-resolution metric takes. */
const highResolutionPeriods: ReadonlySet<number> = new Set([1, 5, 10, 20, 30]);

const millisecondsPerSecond = 1000;

/**
 * Read a period, refusing one real CloudWatch would refuse.
 *
 * Anything shorter than a minute, or not a whole number of minutes, belongs to
 * high-resolution metrics, which this simulation does not store.
 */
export function requiredSimCloudWatchPeriod(period?: number): number {
  if (period === undefined) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "The parameter Period must be present.",
    );
  }

  if (highResolutionPeriods.has(period)) {
    throw new SimCloudWatchUnsimulatedInputException(
      `The parameter Period must be at least ` +
        `${simCloudWatchMinimumPeriodSeconds} seconds. The high-resolution ` +
        `period ${period} is not simulated.`,
    );
  }

  if (
    !Number.isSafeInteger(period) ||
    period < simCloudWatchMinimumPeriodSeconds ||
    period % simCloudWatchMinimumPeriodSeconds !== 0
  ) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter Period must be a multiple of ` +
        `${simCloudWatchMinimumPeriodSeconds} seconds and at least ` +
        `${simCloudWatchMinimumPeriodSeconds}.`,
    );
  }

  return period;
}

/**
 * The instant the period holding a timestamp begins.
 *
 * Periods are measured from the epoch rather than from the request's start
 * time, so the same observation lands in the same bucket whatever window is
 * asked for. That is what real CloudWatch does for every period that divides an
 * hour, which is every period a test is likely to ask for.
 *
 * An alarm is the exception. Its window slides a minute at a time, so it passes
 * the end of its window as the instant its periods are measured from.
 */
export function simCloudWatchPeriodStart(
  timestamp: number,
  periodSeconds: number,
  measuredFrom = 0,
): number {
  const periodMilliseconds = periodSeconds * millisecondsPerSecond;
  const elapsed = timestamp - measuredFrom;

  return (
    measuredFrom + Math.floor(elapsed / periodMilliseconds) * periodMilliseconds
  );
}

/**
 * Combine datapoints into one aggregate per period holding any, earliest
 * first.
 *
 * Bucketing and combining are one step rather than two so that a period can
 * only exist here because something was written into it. A caller therefore
 * gets an aggregate for every period it is given, and has no empty case to
 * handle that could never arise.
 */
export function simCloudWatchPeriodAggregates(
  datapoints: readonly SimCloudWatchDatapoint[],
  periodSeconds: number,
  measuredFrom = 0,
): ReadonlyMap<number, SimCloudWatchAggregate> {
  const buckets = new Map<
    number,
    [SimCloudWatchDatapoint, ...SimCloudWatchDatapoint[]]
  >();

  for (const datapoint of datapoints) {
    const start = simCloudWatchPeriodStart(
      datapoint.timestamp,
      periodSeconds,
      measuredFrom,
    );
    const bucket = buckets.get(start);

    if (bucket === undefined) {
      buckets.set(start, [datapoint]);
    } else {
      bucket.push(datapoint);
    }
  }

  return new Map(
    buckets
      .entries()
      .toArray()
      .toSorted(([left], [right]) => left - right)
      .map(([start, inPeriod]) => [
        start,
        aggregateSimCloudWatchDatapoints(inPeriod),
      ]),
  );
}
