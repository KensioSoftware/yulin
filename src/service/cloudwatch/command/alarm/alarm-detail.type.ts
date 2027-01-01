import type { SimCloudWatchDimensionInput } from "../../metric/sim-cloudwatch-dimension.js";
import type { SimCloudWatchMetricDataQueryInput } from "../query/query.command.js";

/**
 * What DescribeAlarms reports about the alarms related to another, which is
 * less than it reports about an alarm asked for by name.
 */
export interface SimCloudWatchRelatedAlarmDetail {
  readonly AlarmName?: string | undefined;
  readonly AlarmArn?: string | undefined;
  readonly StateValue?: string | undefined;
  readonly StateUpdatedTimestamp?: Date | undefined;
}

/**
 * What DescribeAlarms reports about an alarm of either type.
 */
export interface SimCloudWatchAlarmDetail extends SimCloudWatchRelatedAlarmDetail {
  readonly AlarmDescription?: string | undefined;
  readonly AlarmConfigurationUpdatedTimestamp?: Date | undefined;
  readonly ActionsEnabled?: boolean | undefined;
  readonly OKActions?: readonly string[] | undefined;
  readonly AlarmActions?: readonly string[] | undefined;
  readonly InsufficientDataActions?: readonly string[] | undefined;
  readonly StateReason?: string | undefined;
  readonly StateReasonData?: string | undefined;
}

/**
 * What DescribeAlarms reports about one metric alarm.
 */
export interface SimCloudWatchMetricAlarmDetail extends SimCloudWatchAlarmDetail {
  readonly MetricName?: string | undefined;
  readonly Namespace?: string | undefined;
  readonly Statistic?: string | undefined;
  readonly ExtendedStatistic?: string | undefined;
  readonly Dimensions?: readonly SimCloudWatchDimensionInput[] | undefined;
  readonly Period?: number | undefined;
  readonly Unit?: string | undefined;
  readonly Metrics?: readonly SimCloudWatchMetricDataQueryInput[] | undefined;
  readonly EvaluationPeriods?: number | undefined;
  readonly DatapointsToAlarm?: number | undefined;
  readonly Threshold?: number | undefined;
  readonly ComparisonOperator?: string | undefined;
  readonly TreatMissingData?: string | undefined;
  readonly EvaluateLowSampleCountPercentile?: string | undefined;
}

/**
 * What DescribeAlarms reports about one composite alarm.
 */
export interface SimCloudWatchCompositeAlarmDetail extends SimCloudWatchAlarmDetail {
  readonly AlarmRule?: string | undefined;
  readonly StateTransitionedTimestamp?: Date | undefined;
}
