import type { SimCloudWatchMetricQuery } from "../../metric-query/sim-cloudwatch-metric-query.js";
import type { SimCloudWatchSeries } from "../../metric-query/sim-cloudwatch-series.js";
import type { SimCloudWatchMetricDataResult } from "./query.command.js";

/**
 * What GetMetricData reports for one time series.
 *
 * A metric nothing has been written to gets a result holding no values, as it
 * does on real CloudWatch.
 */
export function simCloudWatchMetricDataResult(
  query: SimCloudWatchMetricQuery,
  { label, values }: SimCloudWatchSeries,
  ascending: boolean,
): SimCloudWatchMetricDataResult {
  const periods = values.entries().toArray();
  const ordered = ascending ? periods : periods.toReversed();

  return {
    Id: query.id,
    Label: label,
    Timestamps: ordered.map(([start]) => new Date(start)),
    Values: ordered.map(([, value]) => value),
    StatusCode: "Complete",
  };
}
