import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import type { SimLogsSubscriptionDistribution } from "../../subscription/sim-logs-subscription-destination.js";
import type { SimLogsSubscriptionFilter } from "../../subscription/sim-logs-subscription-filter.js";
import type { SimLogsSubscriptionFilterDetail } from "./subscription.command.js";

/** What a filter may be called, which is what its ARN can carry. */
const filterNamePattern = /^[^:*]{1,512}$/u;

/**
 * What DescribeSubscriptionFilters reports about one filter.
 */
export function simLogsFilterDetail(
  filter: SimLogsSubscriptionFilter,
): SimLogsSubscriptionFilterDetail {
  return {
    filterName: filter.filterName,
    logGroupName: filter.logGroupName,
    filterPattern: filter.filterPatternText,
    destinationArn: filter.destinationArn,
    roleArn: filter.roleArn,
    distribution: filter.distribution,
    creationTime: filter.creationTime,
  };
}

/**
 * Read the name a subscription filter is identified by on its log group.
 */
export function requiredSimLogsFilterName(filterName?: string): string {
  if (filterName === undefined || filterName.length === 0) {
    throw new SimLogsInvalidParameterException(
      "1 validation error detected: Value at 'filterName' failed to satisfy " +
        "constraint: Member must not be null",
    );
  }

  if (!filterNamePattern.test(filterName)) {
    throw new SimLogsInvalidParameterException(
      `1 validation error detected: Value '${filterName}' at 'filterName' ` +
        `failed to satisfy constraint: Member must have length less than or ` +
        `equal to 512 and satisfy regular expression pattern: [^:*]*`,
    );
  }

  return filterName;
}

/**
 * Read the destination a subscription filter delivers to.
 */
export function requiredSimLogsDestinationArn(destinationArn?: string): string {
  if (destinationArn === undefined || destinationArn.length === 0) {
    throw new SimLogsInvalidParameterException(
      "1 validation error detected: Value at 'destinationArn' failed to " +
        "satisfy constraint: Member must not be null",
    );
  }

  return destinationArn;
}

/**
 * Read how a filter spreads events over a stream's shards.
 *
 * A filter that says nothing is reported as `ByLogStream`, which is the
 * default the API documents.
 */
export function simLogsSubscriptionDistribution(
  distribution = "ByLogStream",
): SimLogsSubscriptionDistribution {
  if (distribution === "Random" || distribution === "ByLogStream") {
    return distribution;
  }

  throw new SimLogsInvalidParameterException(
    `1 validation error detected: Value '${distribution}' at 'distribution' ` +
      `failed to satisfy constraint: Member must satisfy enum value set: ` +
      `[Random, ByLogStream]`,
  );
}
