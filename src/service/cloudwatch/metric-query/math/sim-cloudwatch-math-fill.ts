import {
  type SimCloudWatchGrid,
  type SimCloudWatchSeries,
  simCloudWatchSeries,
} from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  arrayOf,
  type SimCloudWatchMathScope,
  type SimCloudWatchMathValue,
} from "./sim-cloudwatch-math-value.js";

/** What FILL puts where a value is missing. */
export type SimCloudWatchMathFiller =
  | "REPEAT"
  | "LINEAR"
  | SimCloudWatchMathValue;

/**
 * FILL(series, filler), which gives every empty period of the window a value.
 *
 * REPEAT has nothing to repeat before the first value, and LINEAR draws a line
 * between two values, so either can leave the ends of the window empty.
 */
export function simCloudWatchMathFill(
  of: SimCloudWatchMathValue,
  filler: SimCloudWatchMathFiller,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  if (of.kind === "scalar") {
    throw simCloudWatchMathError(
      "FILL takes a time series or an array of time series.",
    );
  }

  const filled = (series: SimCloudWatchSeries): SimCloudWatchSeries => {
    const fill = fillFrom(series, filler, scope.grid);

    return simCloudWatchSeries(
      series.label,
      scope.grid.map((instant) => [
        instant,
        series.values.get(instant) ?? fill(instant),
      ]),
    );
  };

  return of.kind === "series"
    ? { kind: "series", series: filled(of.series) }
    : arrayOf(of.array.map((series) => filled(series)));
}

function fillFrom(
  series: SimCloudWatchSeries,
  filler: SimCloudWatchMathFiller,
  grid: SimCloudWatchGrid,
): (instant: number) => number | undefined {
  if (filler === "REPEAT") {
    const before = lastKnown(series, grid);

    return (instant) => valueAt(series, before.get(instant));
  }

  if (filler === "LINEAR") {
    const before = lastKnown(series, grid);
    const after = lastKnown(series, grid.toReversed());

    return (instant) =>
      between(series, instant, before.get(instant), after.get(instant));
  }

  if (filler.kind === "array") {
    throw simCloudWatchMathError(
      "FILL fills with a number, a time series, REPEAT or LINEAR.",
    );
  }

  return filler.kind === "scalar"
    ? (): number => filler.value
    : (instant): number | undefined => valueAt(filler.series, instant);
}

/**
 * For each instant without a value, the last one before it that has one, going
 * through the instants in the order given.
 */
function lastKnown(
  series: SimCloudWatchSeries,
  instants: SimCloudWatchGrid,
): ReadonlyMap<number, number> {
  const found = new Map<number, number>();
  let last: number | undefined;

  for (const instant of instants) {
    if (series.values.has(instant)) {
      last = instant;
    } else if (last !== undefined) {
      found.set(instant, last);
    }
  }

  return found;
}

function between(
  series: SimCloudWatchSeries,
  instant: number,
  from: number | undefined,
  to: number | undefined,
): number | undefined {
  const start = valueAt(series, from);
  const end = valueAt(series, to);

  return from === undefined ||
    to === undefined ||
    start === undefined ||
    end === undefined
    ? undefined
    : start + ((end - start) * (instant - from)) / (to - from);
}

function valueAt(
  series: SimCloudWatchSeries,
  instant: number | undefined,
): number | undefined {
  return instant === undefined ? undefined : series.values.get(instant);
}
