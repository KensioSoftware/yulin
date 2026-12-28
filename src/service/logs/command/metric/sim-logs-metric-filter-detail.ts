import type { SimLogsMetricFilter } from "../../metric/sim-logs-metric-filter.js";
import type { SimLogsMetricFilterDetail } from "./metric-filter.command.js";

/**
 * What DescribeMetricFilters reports about one filter.
 */
export function simLogsMetricFilterDetail(
  filter: SimLogsMetricFilter,
): SimLogsMetricFilterDetail {
  return {
    filterName: filter.filterName,
    logGroupName: filter.logGroupName,
    filterPattern: filter.filterPatternText,
    metricTransformations: filter.transformations.map((transformation) => ({
      metricName: transformation.metricName,
      metricNamespace: transformation.metricNamespace,
      metricValue: transformation.metricValue,
      defaultValue: transformation.defaultValue,
      unit: transformation.unit,
      dimensions: Object.fromEntries(
        transformation.dimensions.map((dimension) => [
          dimension.name,
          dimension.value,
        ]),
      ),
    })),
    creationTime: filter.creationTime,
  };
}
