import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchUnsimulatedInputException,
} from "../error/sim-cloudwatch.error.js";
import { simCloudWatchMathReferences } from "./math/sim-cloudwatch-math-references.js";
import type {
  SimCloudWatchExpressionQuery,
  SimCloudWatchMetricQuery,
} from "./sim-cloudwatch-metric-query.js";

/**
 * The period an expression is computed at.
 *
 * It is the period of the metrics the expression reads, directly or through
 * other expressions. One reading no metric takes its own `Period`.
 */
export function simCloudWatchExpressionPeriod(
  query: SimCloudWatchExpressionQuery,
  queries: readonly SimCloudWatchMetricQuery[],
): number {
  const [period = query.period, ...others] = metricPeriods(
    query,
    queries,
    new Set(),
  );

  if (others.length > 0) {
    throw new SimCloudWatchUnsimulatedInputException(
      `The expression ${query.id} reads metrics with different periods, and ` +
        `metric math over a mixture of periods is not simulated.`,
    );
  }

  if (period === undefined) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The expression ${query.id} reads no metric to take a period from, so ` +
        `it needs a Period.`,
    );
  }

  return period;
}

function metricPeriods(
  query: SimCloudWatchMetricQuery,
  queries: readonly SimCloudWatchMetricQuery[],
  visited: Set<string>,
): ReadonlySet<number> {
  if (query.kind === "metricStat") {
    return new Set([query.period]);
  }

  visited.add(query.id);

  const { names, metricFilters } = simCloudWatchMathReferences(query.math);
  const read = queries.filter(
    (one) =>
      !visited.has(one.id) &&
      (names.includes(one.id) ||
        (one.kind === "metricStat" &&
          metricFilters.some((filter) => one.id.includes(filter)))),
  );

  return new Set(
    read.flatMap((one) => [...metricPeriods(one, queries, visited)]),
  );
}
