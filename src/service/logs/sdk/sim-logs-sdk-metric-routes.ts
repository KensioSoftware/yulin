import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type {
  SimDeleteMetricFilterCommand,
  SimDescribeMetricFiltersCommand,
  SimPutMetricFilterCommand,
  SimTestMetricFilterCommand,
} from "../command/metric/metric-filter.command.js";
import type { SimLogs } from "../sim-logs.js";

/**
 * The SDK Command routes for metric filters.
 */
export function simLogsSdkMetricRoutes(
  simLogs: SimLogs,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "PutMetricFilterCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.putMetricFilter(
          command as SimPutMetricFilterCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DescribeMetricFiltersCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.describeMetricFilters(
          command as SimDescribeMetricFiltersCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteMetricFilterCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.deleteMetricFilter(
          command as SimDeleteMetricFilterCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "TestMetricFilterCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.testMetricFilter(
          command as SimTestMetricFilterCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
