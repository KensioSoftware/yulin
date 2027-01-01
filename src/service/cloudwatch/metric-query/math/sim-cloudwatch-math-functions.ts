import { simCloudWatchMathCondition } from "./sim-cloudwatch-math-condition.js";
import { simCloudWatchMathDates } from "./sim-cloudwatch-math-dates.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  simCloudWatchMathStatistic,
  simCloudWatchMathStatistics,
} from "./sim-cloudwatch-math-statistics.js";
import {
  simCloudWatchMathTransform,
  simCloudWatchMathTransforms,
} from "./sim-cloudwatch-math-transforms.js";
import {
  requiredArray,
  requiredScalar,
  requiredSeries,
  type SimCloudWatchMathScope,
  type SimCloudWatchMathValue,
  scalarOf,
  seriesOf,
} from "./sim-cloudwatch-math-value.js";

/**
 * Apply a function whose parameters are ordinary values.
 */
export function simCloudWatchMathFunction(
  name: string,
  parameters: readonly SimCloudWatchMathValue[],
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  if (name === "IF") {
    return simCloudWatchMathCondition(scope.label, parameters);
  }

  const [first] = parameters;
  const reduce = simCloudWatchMathStatistics.get(name);

  if (reduce !== undefined) {
    return simCloudWatchMathStatistic(name, reduce, first, scope);
  }

  const transform = simCloudWatchMathTransforms.get(name);

  return transform === undefined
    ? gridOrArrayFunction(name, parameters, scope)
    : simCloudWatchMathTransform(name, transform, first);
}

function gridOrArrayFunction(
  name: string,
  parameters: readonly SimCloudWatchMathValue[],
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  const [first] = parameters;
  const date = simCloudWatchMathDates.get(name);

  if (date !== undefined) {
    if (first === undefined) {
      throw simCloudWatchMathError(`${name} takes one time series.`);
    }

    requiredSeries(first, `What ${name} reads`);

    return seriesOf(
      scope.label,
      scope.grid.map((instant) => [instant, date(new Date(instant))]),
    );
  }

  if (first === undefined) {
    throw simCloudWatchMathError(`${name} is not a function taking nothing.`);
  }

  switch (name) {
    case "TIME_SERIES": {
      const value = requiredScalar(first, "What TIME_SERIES repeats");

      return seriesOf(
        scope.label,
        scope.grid.map((instant) => [instant, value]),
      );
    }
    case "METRIC_COUNT": {
      return scalarOf(requiredArray(first, "What METRIC_COUNT counts").length);
    }
    case "FIRST":
    case "LAST": {
      const array = requiredArray(first, `What ${name} picks from`);

      return seriesOf(
        scope.label,
        array.at(name === "FIRST" ? 0 : -1)?.values ?? [],
      );
    }
    default: {
      throw simCloudWatchMathError(`There is no function named ${name}.`);
    }
  }
}
