import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import {
  SimCloudWatchInvalidParameterCombinationException,
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
  SimCloudWatchUnsimulatedInputException,
} from "../../error/sim-cloudwatch.error.js";
import { requiredSimCloudWatchDimensions } from "../../metric/sim-cloudwatch-dimension.js";
import { requiredSimCloudWatchName } from "../../metric/sim-cloudwatch-name.js";
import { requiredSimCloudWatchNamespace } from "../../metric/sim-cloudwatch-namespace.js";
import { requiredSimCloudWatchPeriod } from "../../metric/sim-cloudwatch-period.js";
import { requiredSimCloudWatchStat } from "../../metric/sim-cloudwatch-stat.js";
import { simCloudWatchUnitOrUndefined } from "../../metric/sim-cloudwatch-unit.js";
import { parseSimCloudWatchMath } from "../../metric-query/math/sim-cloudwatch-math-parser.js";
import type {
  SimCloudWatchExpressionQuery,
  SimCloudWatchMetricQuery,
  SimCloudWatchMetricStatQuery,
} from "../../metric-query/sim-cloudwatch-metric-query.js";
import type {
  SimCloudWatchMetricDataQueryInput,
  SimCloudWatchMetricStatInput,
} from "./query.command.js";

/**
 * What real CloudWatch accepts as a query id: a lower-case letter, then
 * letters, digits and underscores.
 */
const queryIdPattern = /^[a-z][A-Za-z0-9_]*$/;

/** A Metrics Insights query, which goes in the same field as metric math. */
const metricsInsightsPattern = /^\s*SELECT\s/i;

/**
 * Read the queries of a GetMetricData request or a metric math alarm.
 */
export function readSimCloudWatchMetricQueries(
  queries: readonly SimCloudWatchMetricDataQueryInput[],
  accountId: SimAwsAccountId,
): readonly SimCloudWatchMetricQuery[] {
  const read = queries.map((query) => readQuery(query, accountId));
  const ids = new Set(read.map((query) => query.id));

  // A result is only findable by the id its query was given.
  if (ids.size !== read.length) {
    throw new SimCloudWatchInvalidParameterValueException(
      "Every metric data query must carry an Id no other query in the same " +
        "request uses.",
    );
  }

  return read;
}

function readQuery(
  query: SimCloudWatchMetricDataQueryInput,
  accountId: SimAwsAccountId,
): SimCloudWatchMetricQuery {
  const id = requiredQueryId(query.Id);

  if (query.AccountId !== undefined && query.AccountId !== accountId) {
    throw new SimCloudWatchUnsimulatedInputException(
      `The query ${id} reads a metric of the account ${query.AccountId}, and ` +
        `reading another account's metrics is not simulated.`,
    );
  }

  const { Expression: expression, MetricStat: metricStat } = query;

  if (expression !== undefined && metricStat !== undefined) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      `The query ${id} must carry an Expression or a MetricStat, and it ` +
        `carries both.`,
    );
  }

  if (expression !== undefined) {
    return readExpression(id, expression, query);
  }

  if (metricStat !== undefined) {
    return readMetricStat(id, metricStat, query);
  }

  throw new SimCloudWatchMissingRequiredParameterException(
    `The query ${id} must carry an Expression or a MetricStat.`,
  );
}

function readExpression(
  id: string,
  expression: string,
  query: SimCloudWatchMetricDataQueryInput,
): SimCloudWatchExpressionQuery {
  if (metricsInsightsPattern.test(expression)) {
    throw new SimCloudWatchUnsimulatedInputException(
      `The query ${id} is a Metrics Insights query, and those are not ` +
        `simulated.`,
    );
  }

  return {
    kind: "expression",
    id,
    label: query.Label,
    expression,
    math: parseSimCloudWatchMath(expression),
    period:
      query.Period === undefined
        ? undefined
        : requiredSimCloudWatchPeriod(query.Period),
    returnData: query.ReturnData ?? true,
  };
}

function readMetricStat(
  id: string,
  { Metric: metric, Period, Stat, Unit }: SimCloudWatchMetricStatInput,
  query: SimCloudWatchMetricDataQueryInput,
): SimCloudWatchMetricStatQuery {
  if (Stat === undefined) {
    throw new SimCloudWatchMissingRequiredParameterException(
      `The query ${id} must carry a MetricStat.Stat.`,
    );
  }

  return {
    kind: "metricStat",
    id,
    label: query.Label,
    metric: {
      namespace: requiredSimCloudWatchNamespace(metric?.Namespace),
      metricName: requiredSimCloudWatchName("MetricName", metric?.MetricName),
      dimensions: requiredSimCloudWatchDimensions(metric?.Dimensions),
    },
    period: requiredSimCloudWatchPeriod(Period),
    stat: requiredSimCloudWatchStat(Stat),
    unit: simCloudWatchUnitOrUndefined("MetricStat.Unit", Unit),
    returnData: query.ReturnData ?? true,
  };
}

function requiredQueryId(id: string | undefined): string {
  if (id === undefined) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "Every metric data query must carry an Id.",
    );
  }

  if (!queryIdPattern.test(id)) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The query id ${id} must start with a lower-case letter and hold only ` +
        `letters, digits and underscores.`,
    );
  }

  return id;
}
