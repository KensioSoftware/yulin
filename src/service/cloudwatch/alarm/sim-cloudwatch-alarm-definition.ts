import type {
  SimCloudWatchMetricQuery,
  SimCloudWatchMetricStatQuery,
} from "../metric-query/sim-cloudwatch-metric-query.js";
import type { SimCloudWatchAlarmRule } from "./composite/sim-cloudwatch-alarm-rule.js";
import type { SimCloudWatchComparisonOperator } from "./sim-cloudwatch-comparison.js";
import type { SimCloudWatchMissingDataTreatment } from "./sim-cloudwatch-missing-data.js";

/**
 * What a metric alarm and a composite alarm both state.
 */
export interface SimCloudWatchAlarmSettings {
  readonly alarmName: string;
  readonly alarmDescription: string | undefined;

  readonly actionsEnabled: boolean;
  readonly alarmActions: readonly string[];
  readonly okActions: readonly string[];
  readonly insufficientDataActions: readonly string[];
}

/**
 * What an alarm on a percentile does while too few values have been measured.
 */
export type SimCloudWatchLowSampleTreatment = "evaluate" | "ignore";

/**
 * An alarm watching one metric, stated in the alarm's own parameters.
 */
export interface SimCloudWatchWatchedMetric {
  readonly kind: "metric";
  readonly query: SimCloudWatchMetricStatQuery;
  readonly lowSamples: SimCloudWatchLowSampleTreatment | undefined;
}

/**
 * An alarm watching what a `Metrics` list comes to, which is the one query in
 * it that returns data.
 */
export interface SimCloudWatchWatchedQueries {
  readonly kind: "queries";
  readonly queries: readonly SimCloudWatchMetricQuery[];
  readonly returned: SimCloudWatchMetricQuery;
  readonly lowSamples: SimCloudWatchLowSampleTreatment | undefined;
}

/**
 * What one metric alarm watches for, as PutMetricAlarm stated it.
 *
 * Held apart from the alarm itself because it is replaced wholesale: real
 * PutMetricAlarm on a name that exists updates every one of these rather than
 * merging, and the alarm keeps its state and history across the change.
 */
export interface SimCloudWatchAlarmDefinition extends SimCloudWatchAlarmSettings {
  readonly type: "MetricAlarm";

  readonly watches: SimCloudWatchWatchedMetric | SimCloudWatchWatchedQueries;

  /** How long each evaluated period is, in seconds. */
  readonly period: number;

  /** How many periods the alarm decides on each time it evaluates. */
  readonly evaluationPeriods: number;

  /** How many of those must breach for the alarm to fire. */
  readonly datapointsToAlarm: number;

  readonly threshold: number;
  readonly comparisonOperator: SimCloudWatchComparisonOperator;
  readonly treatMissingData: SimCloudWatchMissingDataTreatment;
}

/**
 * What one composite alarm watches for, as PutCompositeAlarm stated it.
 */
export interface SimCloudWatchCompositeAlarmDefinition extends SimCloudWatchAlarmSettings {
  readonly type: "CompositeAlarm";
  readonly rule: SimCloudWatchAlarmRule;
}
