import type { SimCloudWatchDimension } from "../../metric/sim-cloudwatch-dimension.js";
import type {
  SimCloudWatchMetricQuery,
  SimCloudWatchMetricStatQuery,
} from "../../metric-query/sim-cloudwatch-metric-query.js";
import type { SimCloudWatchAlarmDefinition } from "../sim-cloudwatch-alarm-definition.js";

/**
 * The `Trigger` of a metric alarm's SNS notification.
 */
export function simCloudWatchAlarmTrigger(
  definition: SimCloudWatchAlarmDefinition,
): object {
  const { watches } = definition;

  return {
    ...(watches.kind === "metric"
      ? singleMetric(watches.query)
      : { Metrics: watches.queries.map((query) => queryDocument(query)) }),
    Period: definition.period,
    EvaluationPeriods: definition.evaluationPeriods,
    DatapointsToAlarm: definition.datapointsToAlarm,
    ComparisonOperator: definition.comparisonOperator,
    Threshold: definition.threshold,
    TreatMissingData: definition.treatMissingData,
    EvaluateLowSampleCountPercentile:
      (watches.kind === "metric" ? watches.lowSamples : undefined) ?? null,
  };
}

function singleMetric(query: SimCloudWatchMetricStatQuery): object {
  const { metric, stat } = query;

  return {
    MetricName: metric.metricName,
    Namespace: metric.namespace,
    ...(stat.isExtended
      ? { StatisticType: "ExtendedStatistic", ExtendedStatistic: stat.name }
      : { StatisticType: "Statistic", Statistic: stat.name.toUpperCase() }),
    Unit: query.unit ?? null,
    Dimensions: dimensionList(metric.dimensions),
  };
}

function queryDocument(query: SimCloudWatchMetricQuery): object {
  const { id, label, returnData } = query;
  const common = { Id: id, Label: label, ReturnData: returnData };

  if (query.kind === "expression") {
    return { ...common, Expression: query.expression };
  }

  const { metric, period, stat, unit } = query;

  return {
    ...common,
    MetricStat: {
      Metric: {
        Dimensions: dimensionList(metric.dimensions),
        MetricName: metric.metricName,
        Namespace: metric.namespace,
      },
      Period: period,
      Stat: stat.name,
      Unit: unit,
    },
  };
}

function dimensionList(
  dimensions: readonly SimCloudWatchDimension[],
): readonly object[] {
  return dimensions.map(({ name, value }) => ({ value, name }));
}
