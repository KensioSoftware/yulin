import {
  type SimCloudWatchGrid,
  type SimCloudWatchSeries,
  simCloudWatchSeries,
} from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";

/**
 * What part of an expression comes to: a number, a time series, or an array of
 * time series.
 */
export type SimCloudWatchMathValue =
  | { readonly kind: "scalar"; readonly value: number }
  | { readonly kind: "series"; readonly series: SimCloudWatchSeries }
  | { readonly kind: "array"; readonly array: readonly SimCloudWatchSeries[] };

/**
 * What an expression is evaluated within.
 */
export interface SimCloudWatchMathScope {
  /** The label a computed series is given. */
  readonly label: string;

  /** Every period of the window. */
  readonly grid: SimCloudWatchGrid;

  /** The value of another query in the same request. */
  readonly named: (id: string) => SimCloudWatchMathValue;

  /** The metrics in the request, without its expressions. */
  readonly metrics: () => readonly SimCloudWatchMathMetric[];
}

/**
 * One metric in the request, with the series it reads.
 */
export interface SimCloudWatchMathMetric {
  readonly id: string;
  readonly period: number;
  readonly series: SimCloudWatchSeries;
}

/** Make a scalar value. */
export function scalarOf(value: number): SimCloudWatchMathValue {
  return { kind: "scalar", value };
}

/** Make a series value from points. */
export function seriesOf(
  label: string,
  points: Iterable<readonly [number, number | undefined]>,
): SimCloudWatchMathValue {
  return { kind: "series", series: simCloudWatchSeries(label, points) };
}

/** Make an array value. */
export function arrayOf(
  array: readonly SimCloudWatchSeries[],
): SimCloudWatchMathValue {
  return { kind: "array", array };
}

/** Read a value that has to be a number. */
export function requiredScalar(
  value: SimCloudWatchMathValue,
  wanted: string,
): number {
  if (value.kind !== "scalar") {
    throw simCloudWatchMathError(`${wanted} must be a single number.`);
  }

  return value.value;
}

/** Read a value that has to be one time series. */
export function requiredSeries(
  value: SimCloudWatchMathValue,
  wanted: string,
): SimCloudWatchSeries {
  if (value.kind !== "series") {
    throw simCloudWatchMathError(`${wanted} must be a single time series.`);
  }

  return value.series;
}

/** Read a value that has to be an array of time series. */
export function requiredArray(
  value: SimCloudWatchMathValue,
  wanted: string,
): readonly SimCloudWatchSeries[] {
  if (value.kind !== "array") {
    throw simCloudWatchMathError(`${wanted} must be an array of time series.`);
  }

  return value.array;
}
