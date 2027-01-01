import type { SimCloudWatchAlarmDefinition } from "../../alarm/sim-cloudwatch-alarm-definition.js";
import {
  isSimCloudWatchCompositeAlarm,
  type SimCloudWatchAlarm,
  type SimCloudWatchAlarmStanding,
  type SimCloudWatchAnyAlarm,
  type SimCloudWatchCompositeAlarm,
} from "../../alarm/sim-cloudwatch-alarm.js";
import type { SimCloudWatchAlarmHistoryItem } from "../../alarm/sim-cloudwatch-alarm-history.js";
import type { SimCloudWatchDimension } from "../../metric/sim-cloudwatch-dimension.js";
import type { SimCloudWatchMetricQuery } from "../../metric-query/sim-cloudwatch-metric-query.js";
import type { SimCloudWatchDimensionInput } from "../../metric/sim-cloudwatch-dimension.js";
import type { SimCloudWatchMetricDataQueryInput } from "../query/query.command.js";
import type { SimCloudWatchAlarmHistoryItemDetail } from "./alarm.command.js";
import type {
  SimCloudWatchAlarmDetail,
  SimCloudWatchCompositeAlarmDetail,
  SimCloudWatchMetricAlarmDetail,
} from "./alarm-detail.type.js";

/**
 * What DescribeAlarms reports about one metric alarm.
 */
export function simCloudWatchMetricAlarmDetail(
  alarm: SimCloudWatchAlarm,
): SimCloudWatchMetricAlarmDetail {
  const definition = alarm.definition;

  return {
    ...commonDetail(alarm),
    ...watchedDetail(definition),
    EvaluationPeriods: definition.evaluationPeriods,
    DatapointsToAlarm: definition.datapointsToAlarm,
    Threshold: definition.threshold,
    ComparisonOperator: definition.comparisonOperator,
    TreatMissingData: definition.treatMissingData,
  };
}

/**
 * What DescribeAlarms reports about one composite alarm.
 */
export function simCloudWatchCompositeAlarmDetail(
  alarm: SimCloudWatchCompositeAlarm,
): SimCloudWatchCompositeAlarmDetail {
  return {
    ...commonDetail(alarm),
    AlarmRule: alarm.definition.rule.text,
    StateTransitionedTimestamp: alarm.stateUpdatedAt,
  };
}

function commonDetail(alarm: SimCloudWatchAnyAlarm): SimCloudWatchAlarmDetail {
  const definition = alarm.definition;

  return {
    AlarmName: alarm.name,
    AlarmArn: alarm.arn,
    AlarmDescription: definition.alarmDescription,
    AlarmConfigurationUpdatedTimestamp: alarm.configurationUpdatedAt,
    ActionsEnabled: definition.actionsEnabled,
    OKActions: definition.okActions,
    AlarmActions: definition.alarmActions,
    InsufficientDataActions: definition.insufficientDataActions,
    StateValue: alarm.state,
    StateReason: alarm.stateReason,
    StateReasonData: alarm.stateReasonData,
    StateUpdatedTimestamp: alarm.stateUpdatedAt,
  };
}

/** The metric an alarm watches, or the queries. */
function watchedDetail({
  watches,
  period,
}: SimCloudWatchAlarmDefinition): SimCloudWatchMetricAlarmDetail {
  if (watches.kind === "queries") {
    return {
      Metrics: watches.queries.map((query) => queryDetail(query)),
      EvaluateLowSampleCountPercentile: watches.lowSamples,
    };
  }

  const { metric, stat, unit } = watches.query;

  return {
    MetricName: metric.metricName,
    Namespace: metric.namespace,
    [stat.isExtended ? "ExtendedStatistic" : "Statistic"]: stat.name,
    Dimensions: dimensionDetails(metric.dimensions),
    Period: period,
    Unit: unit,
    EvaluateLowSampleCountPercentile: watches.lowSamples,
  };
}

function queryDetail(
  query: SimCloudWatchMetricQuery,
): SimCloudWatchMetricDataQueryInput {
  const common = {
    Id: query.id,
    Label: query.label,
    ReturnData: query.returnData,
  };

  return query.kind === "expression"
    ? { ...common, Expression: query.expression, Period: query.period }
    : {
        ...common,
        MetricStat: {
          Metric: {
            Namespace: query.metric.namespace,
            MetricName: query.metric.metricName,
            Dimensions: dimensionDetails(query.metric.dimensions),
          },
          Period: query.period,
          Stat: query.stat.name,
          Unit: query.unit,
        },
      };
}

function dimensionDetails(
  dimensions: readonly SimCloudWatchDimension[],
): readonly SimCloudWatchDimensionInput[] {
  return dimensions.map(({ name, value }) => ({ Name: name, Value: value }));
}

/**
 * What DescribeAlarmHistory reports about one state change.
 *
 * `HistoryData` is the JSON real CloudWatch puts there, which is what a test
 * reads to find why the alarm moved rather than just that it did.
 */
export function simCloudWatchAlarmHistoryDetail(
  alarm: SimCloudWatchAnyAlarm,
  item: SimCloudWatchAlarmHistoryItem,
): SimCloudWatchAlarmHistoryItemDetail {
  const { transition } = item;

  return {
    AlarmName: alarm.name,
    AlarmType: isSimCloudWatchCompositeAlarm(alarm)
      ? "CompositeAlarm"
      : "MetricAlarm",
    Timestamp: item.timestamp,
    HistoryItemType: "StateUpdate",
    HistorySummary: `Alarm updated from ${item.previousState} to ${item.state}`,
    HistoryData: JSON.stringify({
      version: "1.0",
      oldState: standingDetail(transition.previous),
      newState: standingDetail(transition),
    }),
  };
}

function standingDetail({
  state,
  reason,
  reasonData,
}: SimCloudWatchAlarmStanding): object {
  return {
    stateValue: state,
    stateReason: reason,
    // SetAlarmState takes only reason data that parses.
    stateReasonData:
      reasonData === undefined
        ? undefined
        : (JSON.parse(reasonData) as unknown),
  };
}
