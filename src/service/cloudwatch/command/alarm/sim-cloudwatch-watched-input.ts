import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type {
  SimCloudWatchLowSampleTreatment,
  SimCloudWatchWatchedMetric,
  SimCloudWatchWatchedQueries,
} from "../../alarm/sim-cloudwatch-alarm-definition.js";
import {
  SimCloudWatchInvalidParameterCombinationException,
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
} from "../../error/sim-cloudwatch.error.js";
import { requiredSimCloudWatchDimensions } from "../../metric/sim-cloudwatch-dimension.js";
import { SimCloudWatchMetricStore } from "../../metric/sim-cloudwatch-metric-store.js";
import { requiredSimCloudWatchName } from "../../metric/sim-cloudwatch-name.js";
import { requiredSimCloudWatchNamespace } from "../../metric/sim-cloudwatch-namespace.js";
import { requiredSimCloudWatchPeriod } from "../../metric/sim-cloudwatch-period.js";
import {
  requiredSimCloudWatchStat,
  type SimCloudWatchStat,
} from "../../metric/sim-cloudwatch-stat.js";
import { requiredSimCloudWatchStatistic } from "../../metric/sim-cloudwatch-statistic.js";
import { simCloudWatchUnitOrUndefined } from "../../metric/sim-cloudwatch-unit.js";
import { simCloudWatchExpressionPeriod } from "../../metric-query/sim-cloudwatch-expression-period.js";
import { SimCloudWatchQueryEvaluation } from "../../metric-query/sim-cloudwatch-query-evaluation.js";
import { readSimCloudWatchMetricQueries } from "../query/sim-cloudwatch-metric-query-input.js";
import type { SimPutMetricAlarmCommandInput } from "./alarm.command.js";
import {
  requiredSimCloudWatchValue,
  simCloudWatchLowSampleTreatment,
} from "./sim-cloudwatch-alarm-numbers.js";

/** How many of each kind of query a `Metrics` list may hold. */
const maximumOfEachKind = 10;

/** The parameters `Metrics` takes the place of. */
const singleMetricFields = [
  "MetricName",
  "Namespace",
  "Dimensions",
  "Period",
  "Unit",
  "Statistic",
  "ExtendedStatistic",
] as const;

/**
 * What an alarm watches, and the period it watches it over.
 */
interface SimCloudWatchWatched {
  readonly watches: SimCloudWatchWatchedMetric | SimCloudWatchWatchedQueries;
  readonly period: number;
}

/**
 * Read what a metric alarm watches, which is one metric or a `Metrics` list.
 */
export function readSimCloudWatchWatched(
  input: SimPutMetricAlarmCommandInput,
  accountId: SimAwsAccountId,
): SimCloudWatchWatched {
  const { Metrics: metrics } = input;
  const lowSamples = simCloudWatchLowSampleTreatment(
    input.EvaluateLowSampleCountPercentile,
  );

  if (metrics === undefined) {
    return readMetric(input, lowSamples);
  }

  // oxlint-disable-next-line security/detect-object-injection
  const clash = singleMetricFields.find((field) => input[field] !== undefined);

  if (clash !== undefined) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      `The parameters Metrics and ${clash} cannot be used in the same request.`,
    );
  }

  return readQueries(
    readSimCloudWatchMetricQueries(metrics, accountId),
    lowSamples,
  );
}

function readMetric(
  input: SimPutMetricAlarmCommandInput,
  lowSamples: SimCloudWatchLowSampleTreatment | undefined,
): SimCloudWatchWatched {
  const period = requiredSimCloudWatchPeriod(input.Period);
  const stat = readStat(input);

  return {
    period,
    watches: {
      kind: "metric",
      query: {
        kind: "metricStat",
        id: "m1",
        label: undefined,
        metric: {
          namespace: requiredSimCloudWatchNamespace(input.Namespace),
          metricName: requiredSimCloudWatchName("MetricName", input.MetricName),
          dimensions: requiredSimCloudWatchDimensions(input.Dimensions),
        },
        period,
        stat,
        unit: simCloudWatchUnitOrUndefined("Unit", input.Unit),
        returnData: true,
      },
      lowSamples,
    },
  };
}

function readStat({
  Statistic: statistic,
  ExtendedStatistic: extended,
}: SimPutMetricAlarmCommandInput): SimCloudWatchStat {
  if (statistic !== undefined && extended !== undefined) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      "The parameters Statistic and ExtendedStatistic cannot be used in the " +
        "same request.",
    );
  }

  if (extended === undefined) {
    return requiredSimCloudWatchStat(
      requiredSimCloudWatchStatistic(
        requiredSimCloudWatchValue("Statistic", statistic),
      ),
    );
  }

  const stat = requiredSimCloudWatchStat(extended);

  if (!stat.isExtended) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The value ${extended} goes in Statistic, and it was given in ` +
        `ExtendedStatistic.`,
    );
  }

  return stat;
}

function readQueries(
  queries: SimCloudWatchWatchedQueries["queries"],
  lowSamples: SimCloudWatchLowSampleTreatment | undefined,
): SimCloudWatchWatched {
  const expressions = queries.filter((query) => query.kind === "expression");

  if (
    expressions.length > maximumOfEachKind ||
    queries.length - expressions.length > maximumOfEachKind
  ) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter Metrics may hold at most ${maximumOfEachKind} metrics ` +
        `and ${maximumOfEachKind} expressions.`,
    );
  }

  const [returned, another] = queries.filter((query) => query.returnData);

  if (returned === undefined || another !== undefined) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "Exactly one entry of Metrics must have ReturnData set to true, and it " +
        "is true where it is left out.",
    );
  }

  const period =
    returned.kind === "expression"
      ? simCloudWatchExpressionPeriod(returned, queries)
      : returned.period;

  requireSingleSeries(queries, returned, period);

  return {
    period,
    watches: { kind: "queries", queries, returned, lowSamples },
  };
}

/**
 * Evaluate the queries against no data, to refuse at PutMetricAlarm what could
 * never be evaluated.
 */
function requireSingleSeries(
  queries: SimCloudWatchWatchedQueries["queries"],
  returned: SimCloudWatchWatchedQueries["returned"],
  period: number,
): void {
  const series = new SimCloudWatchQueryEvaluation({
    metrics: new SimCloudWatchMetricStore(),
    queries,
    range: { startTime: 0, endTime: period * 1000 },
  }).series(returned);

  if (series.length !== 1) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The query ${returned.id} comes to ${series.length} time series, and an ` +
        `alarm watches one.`,
    );
  }
}
