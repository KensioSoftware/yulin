import type { SimLogsStoredEvent } from "../event/sim-logs-event.js";
import { SimLogsFilterPattern } from "../event/sim-logs-filter-pattern.js";
import {
  simLogsSubscribedEvents,
  type SimLogsSubscribedEvent,
} from "./sim-logs-subscribed-event.js";

import type {
  SimLogsSubscriptionDestination,
  SimLogsSubscriptionDistribution,
} from "./sim-logs-subscription-destination.js";

interface SimLogsSubscriptionFilterProperties extends SimLogsSubscriptionDestination {
  readonly filterName: string;
  readonly filterPattern: string | undefined;
  readonly creationTime: number;
}

/**
 * One subscription filter on a log group.
 *
 * The pattern is compiled once, when the filter is put, so a pattern this
 * simulator cannot read is refused there rather than on the first event that
 * happens to arrive. Real CloudWatch Logs validates it at `PutSubscriptionFilter`
 * too.
 */
export class SimLogsSubscriptionFilter implements SimLogsSubscriptionDestination {
  readonly filterName: string;
  readonly logGroupName: string;
  readonly filterPatternText: string;
  readonly destinationArn: string;
  readonly roleArn: string | undefined;
  readonly distribution: SimLogsSubscriptionDistribution;
  readonly creationTime: number;

  readonly #pattern: SimLogsFilterPattern;

  constructor(properties: SimLogsSubscriptionFilterProperties) {
    this.filterName = properties.filterName;
    this.logGroupName = properties.logGroupName;
    this.filterPatternText = properties.filterPattern ?? "";
    this.destinationArn = properties.destinationArn;
    this.roleArn = properties.roleArn;
    this.distribution = properties.distribution;
    this.creationTime = properties.creationTime;
    this.#pattern = new SimLogsFilterPattern(properties.filterPattern);
  }

  /**
   * Whether this filter's pattern carries a regular expression.
   */
  get hasRegex(): boolean {
    return this.#pattern.hasRegex;
  }

  /**
   * The events this filter wants, out of the ones written.
   */
  wanted(
    events: readonly SimLogsStoredEvent[],
  ): readonly SimLogsSubscribedEvent[] {
    return simLogsSubscribedEvents(this.#pattern, events);
  }
}
