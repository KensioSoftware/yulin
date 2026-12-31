import {
  type SimCloudWatchSeries,
  simCloudWatchInstants,
  simCloudWatchSeries,
} from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import type { SimCloudWatchMathOperator } from "./sim-cloudwatch-math-node.js";
import {
  arrayOf,
  type SimCloudWatchMathValue,
  scalarOf,
} from "./sim-cloudwatch-math-value.js";

type Combine = (left: number, right: number) => number;

const operations: Readonly<Record<SimCloudWatchMathOperator, Combine>> = {
  "+": (left, right) => left + right,
  "-": (left, right) => left - right,
  "*": (left, right) => left * right,
  "/": (left, right) => left / right,
  "^": (left, right) => left ** right,
  "==": (left, right) => Number(left === right),
  "!=": (left, right) => Number(left !== right),
  "<": (left, right) => Number(left < right),
  ">": (left, right) => Number(left > right),
  "<=": (left, right) => Number(left <= right),
  ">=": (left, right) => Number(left >= right),
  "&&": (left, right) => Number(left !== 0 && right !== 0),
  "||": (left, right) => Number(left !== 0 || right !== 0),
};

/**
 * Apply an operator to two values.
 *
 * Where only one of two time series has a value for an instant, the other is
 * read as 0. An instant neither has a value for stays empty.
 */
export function simCloudWatchMathOperation(
  operator: SimCloudWatchMathOperator,
  left: SimCloudWatchMathValue,
  right: SimCloudWatchMathValue,
): SimCloudWatchMathValue {
  // oxlint-disable-next-line security/detect-object-injection
  const combine = operations[operator];

  if (left.kind === "scalar" && right.kind === "scalar") {
    return scalarOf(combine(left.value, right.value));
  }

  if (left.kind === "array") {
    if (right.kind === "array") {
      throw simCloudWatchMathError(
        `${operator} takes one array of time series, and it was given two.`,
      );
    }

    return arrayOf(
      left.array.map((one) => combined(combine, one.label, one, sideOf(right))),
    );
  }

  if (right.kind === "array") {
    return arrayOf(
      right.array.map((one) => combined(combine, one.label, sideOf(left), one)),
    );
  }

  return {
    kind: "series",
    series: combined(combine, "", sideOf(left), sideOf(right)),
  };
}

/** One operand, once arrays have been taken apart. */
type Side = number | SimCloudWatchSeries;

function sideOf(
  value: Exclude<SimCloudWatchMathValue, { kind: "array" }>,
): Side {
  return value.kind === "scalar" ? value.value : value.series;
}

function combined(
  combine: Combine,
  label: string,
  left: Side,
  right: Side,
): SimCloudWatchSeries {
  const series = [left, right].filter((side) => typeof side !== "number");

  return simCloudWatchSeries(
    label,
    simCloudWatchInstants(series).map((instant) => [
      instant,
      combine(at(left, instant), at(right, instant)),
    ]),
  );
}

function at(side: Side, instant: number): number {
  return typeof side === "number" ? side : (side.values.get(instant) ?? 0);
}
