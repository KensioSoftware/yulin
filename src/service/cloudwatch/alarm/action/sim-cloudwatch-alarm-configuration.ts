import type { SimCloudWatchDimension } from "../../metric/sim-cloudwatch-dimension.js";
import type { SimCloudWatchMetricQuery } from "../../metric-query/sim-cloudwatch-metric-query.js";
import {
  isSimCloudWatchCompositeAlarm,
  type SimCloudWatchAnyAlarm,
} from "../sim-cloudwatch-alarm.js";

/**
 * What an alarm watches, as a state change event and a Lambda action's payload
 * both describe it.
 */
export function simCloudWatchAlarmConfiguration(
  alarm: SimCloudWatchAnyAlarm,
): object {
  const description = alarm.definition.alarmDescription;

  if (isSimCloudWatchCompositeAlarm(alarm)) {
    return { description, alarmRule: alarm.definition.rule.text };
  }

  const { watches } = alarm.definition;

  return {
    description,
    metrics:
      watches.kind === "metric"
        ? [queryDocument(watches.query)]
        : watches.queries.map((query) => queryDocument(query)),
  };
}

function queryDocument(query: SimCloudWatchMetricQuery): object {
  const { id, label, returnData } = query;

  if (query.kind === "expression") {
    return { id, expression: query.expression, label, returnData };
  }

  const { metric, period, stat, unit } = query;

  return {
    id,
    label,
    metricStat: {
      metric: {
        namespace: metric.namespace,
        name: metric.metricName,
        dimensions: dimensionMap(metric.dimensions),
      },
      period,
      stat: stat.name,
      unit,
    },
    returnData,
  };
}

function dimensionMap(
  dimensions: readonly SimCloudWatchDimension[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(dimensions.map(({ name, value }) => [name, value]));
}
