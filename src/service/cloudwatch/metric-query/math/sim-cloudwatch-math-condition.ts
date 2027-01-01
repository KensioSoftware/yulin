import type { SimCloudWatchSeries } from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  requiredSeries,
  type SimCloudWatchMathValue,
  seriesOf,
} from "./sim-cloudwatch-math-value.js";

/** What one arm of an IF gives at an instant. */
type Arm = (instant: number) => number | undefined;

const nothing: Arm = (instant) => new Map<number, number>().get(instant);

/**
 * IF(condition, whenTrue, whenFalse), where any value but 0 is true.
 *
 * AWS documents what happens to an instant an arm has no value for. It is 0
 * where the first arm is a time series, and dropped from the second arm where
 * the first is a number.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/using-metric-math.html#using-IF-expressions
 */
export function simCloudWatchMathCondition(
  label: string,
  parameters: readonly SimCloudWatchMathValue[],
): SimCloudWatchMathValue {
  const [condition, whenTrue, whenFalse] = parameters;

  if (condition === undefined || whenTrue === undefined) {
    throw simCloudWatchMathError(
      "IF takes a condition, a value for true and an optional value for false.",
    );
  }

  if (condition.kind === "scalar") {
    return constantCondition(label, condition.value, whenTrue, whenFalse);
  }

  const missing = whenTrue.kind === "series" ? 0 : undefined;
  const whenTrueAt = arm(whenTrue, 0);
  const whenFalseAt =
    whenFalse === undefined ? nothing : arm(whenFalse, missing);

  return seriesOf(
    label,
    requiredSeries(condition, "The condition of IF")
      .values.entries()
      .map(([instant, holds]) => [
        instant,
        holds === 0 ? whenFalseAt(instant) : whenTrueAt(instant),
      ]),
  );
}

/**
 * A condition that is one number picks a whole time series.
 */
function constantCondition(
  label: string,
  condition: number,
  whenTrue: SimCloudWatchMathValue,
  whenFalse: SimCloudWatchMathValue | undefined,
): SimCloudWatchMathValue {
  const wanted = "What IF gives for a condition that is a number";
  const first: SimCloudWatchSeries = requiredSeries(whenTrue, wanted);
  const second =
    whenFalse === undefined ? undefined : requiredSeries(whenFalse, wanted);
  const picked = condition === 0 ? second : first;

  return seriesOf(label, picked?.values ?? []);
}

function arm(value: SimCloudWatchMathValue, missing: number | undefined): Arm {
  if (value.kind === "scalar") {
    return () => value.value;
  }

  const { values } = requiredSeries(value, "What IF gives");

  return (instant) => values.get(instant) ?? missing;
}
