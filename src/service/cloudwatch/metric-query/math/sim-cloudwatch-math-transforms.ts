import {
  type SimCloudWatchSeries,
  simCloudWatchSeries,
} from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  arrayOf,
  type SimCloudWatchMathValue,
} from "./sim-cloudwatch-math-value.js";

const millisecondsPerSecond = 1000;

/** One point of a series. */
type Point = readonly [instant: number, value: number];

type Transform = (points: readonly Point[]) => readonly Point[];

/** Apply a function to each value. */
function each(change: (value: number) => number): Transform {
  return (points) => points.map(([instant, value]) => [instant, change(value)]);
}

/** Compare each point with the one before it, which the first has none of. */
function step(change: (point: Point, before: Point) => number): Transform {
  return (points) =>
    points.flatMap((point, index) => {
      const before = index === 0 ? undefined : points.at(index - 1);

      return before === undefined
        ? []
        : [[point[0], change(point, before)] as const];
    });
}

const difference = (point: Point, before: Point): number =>
  point[1] - before[1];

const seconds = (point: Point, before: Point): number =>
  (point[0] - before[0]) / millisecondsPerSecond;

function runningSum(points: readonly Point[]): readonly Point[] {
  let total = 0;

  return points.map(([instant, value]) => {
    total += value;

    return [instant, total];
  });
}

/**
 * The functions that turn each time series they are given into another.
 */
export const simCloudWatchMathTransforms: ReadonlyMap<string, Transform> =
  new Map<string, Transform>([
    ["ABS", each(Math.abs)],
    ["CEIL", each(Math.ceil)],
    ["FLOOR", each(Math.floor)],
    ["LOG", each(Math.log)],
    ["LOG10", each(Math.log10)],
    ["DIFF", step(difference)],
    ["DIFF_TIME", step(seconds)],
    [
      "RATE",
      step(
        (point, before) => difference(point, before) / seconds(point, before),
      ),
    ],
    ["RUNNING_SUM", runningSum],
  ]);

/**
 * Apply one of those functions.
 */
export function simCloudWatchMathTransform(
  name: string,
  transform: Transform,
  of: SimCloudWatchMathValue | undefined,
): SimCloudWatchMathValue {
  if (of === undefined || of.kind === "scalar") {
    throw simCloudWatchMathError(
      `${name} takes a time series or an array of time series.`,
    );
  }

  const changed = (series: SimCloudWatchSeries): SimCloudWatchSeries =>
    simCloudWatchSeries(
      series.label,
      transform(series.values.entries().toArray()),
    );

  return of.kind === "series"
    ? { kind: "series", series: changed(of.series) }
    : arrayOf(of.array.map((series) => changed(series)));
}
