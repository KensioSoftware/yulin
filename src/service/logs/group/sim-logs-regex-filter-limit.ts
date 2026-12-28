import { SimLogsLimitExceededException } from "../error/sim-logs.error.js";
import type { SimLogsLogGroup } from "./sim-logs-log-group.js";

/**
 * How many of a log group's metric and subscription filters may carry a
 * regular expression.
 */
export const simLogsMaximumRegexFilters = 5;

/**
 * What a filter being put has to say for the limit to be worked out.
 */
interface SimLogsRegexFilter {
  readonly filterName: string;
  readonly hasRegex: boolean;
}

/**
 * Refuse a filter that would take a log group past the number of patterns
 * containing regular expressions CloudWatch Logs allows on it.
 *
 * `siblings` are the group's filters of the same kind. A filter of the same
 * name among them is being replaced, and does not count.
 */
export function refuseTooManySimLogsRegexFilters(
  group: SimLogsLogGroup,
  siblings: readonly SimLogsRegexFilter[],
  filter: SimLogsRegexFilter,
): void {
  if (!filter.hasRegex) {
    return;
  }

  const replaced = siblings.find(
    ({ filterName }) => filterName === filter.filterName,
  );
  const held = [
    ...group.metricFilters.all,
    ...group.subscriptionFilters.all,
  ].filter((other) => other !== replaced && other.hasRegex);

  if (held.length >= simLogsMaximumRegexFilters) {
    throw new SimLogsLimitExceededException(
      `Resource limit exceeded: a log group may have at most ` +
        `${simLogsMaximumRegexFilters} filter patterns containing regular ` +
        `expressions`,
    );
  }
}
