import { simCloudWatchInstants } from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  type SimCloudWatchMathScope,
  type SimCloudWatchMathValue,
  scalarOf,
  seriesOf,
} from "./sim-cloudwatch-math-value.js";

/**
 * Reduce some values, told how many there would be if none were missing.
 */
type Reduce = (values: readonly number[], slots: number) => number;

const total = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0);

/** An average reads a missing value as 0, so it divides by every slot. */
const average: Reduce = (values, slots) => total(values) / slots;

/** The population standard deviation of the values that are there. */
const deviation: Reduce = (values) => {
  const mean = average(values, values.length);
  const squares = values.map((value) => (value - mean) ** 2);

  return Math.sqrt(average(squares, values.length));
};

/**
 * The functions that reduce one time series to a number, and an array of time
 * series to one time series.
 */
export const simCloudWatchMathStatistics: ReadonlyMap<string, Reduce> = new Map<
  string,
  Reduce
>([
  ["SUM", total],
  ["AVG", average],
  [
    "MIN",
    (values): number =>
      values.reduce((least, value) => Math.min(least, value), Infinity),
  ],
  [
    "MAX",
    (values): number =>
      values.reduce((most, value) => Math.max(most, value), -Infinity),
  ],
  ["STDDEV", deviation],
  ["DATAPOINT_COUNT", (values): number => values.length],
]);

/**
 * Apply one of those functions.
 */
export function simCloudWatchMathStatistic(
  name: string,
  reduce: Reduce,
  of: SimCloudWatchMathValue | undefined,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  if (of === undefined || of.kind === "scalar") {
    throw simCloudWatchMathError(
      `${name} takes a time series or an array of time series.`,
    );
  }

  if (of.kind === "series") {
    return scalarOf(
      reduce(of.series.values.values().toArray(), scope.grid.length),
    );
  }

  const { array } = of;

  return seriesOf(
    scope.label,
    simCloudWatchInstants(array).map((instant) => [
      instant,
      reduce(
        array.flatMap((one) => one.values.get(instant) ?? []),
        array.length,
      ),
    ]),
  );
}
