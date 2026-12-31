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
  const known = grid.filter((instant) => series.values.has(instant));
  const before = (instant: number): number | undefined =>
    known.findLast((one) => one < instant);

  if (filler === "REPEAT") {
    return (instant) => valueAt(series, before(instant));
  }

  if (filler === "LINEAR") {
    return (instant) =>
      between(
        series,
        instant,
        before(instant),
        known.find((one) => one > instant),
      );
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
