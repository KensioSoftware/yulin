import type { SimCloudWatchMetricIdentity } from "../metric/sim-cloudwatch-metric.js";
import type { SimCloudWatchStat } from "../metric/sim-cloudwatch-stat.js";
import type { SimCloudWatchUnit } from "../metric/sim-cloudwatch-unit.js";
import type { SimCloudWatchMathNode } from "./math/sim-cloudwatch-math-node.js";

/**
 * A query reading one statistic of one metric.
 */
export interface SimCloudWatchMetricStatQuery {
  readonly kind: "metricStat";
  readonly id: string;
  readonly label: string | undefined;
  readonly metric: SimCloudWatchMetricIdentity;
  readonly period: number;
  readonly stat: SimCloudWatchStat;
  readonly unit: SimCloudWatchUnit | undefined;
  readonly returnData: boolean;
}

/**
 * A query computing a metric math expression over the other queries.
 */
export interface SimCloudWatchExpressionQuery {
  readonly kind: "expression";
  readonly id: string;
  readonly label: string | undefined;

  /** The expression as the request wrote it. */
  readonly expression: string;
  readonly math: SimCloudWatchMathNode;
  readonly period: number | undefined;
  readonly returnData: boolean;
}

/**
 * One entry of a `MetricDataQueries` or `Metrics` list.
 */
export type SimCloudWatchMetricQuery =
  | SimCloudWatchMetricStatQuery
  | SimCloudWatchExpressionQuery;
