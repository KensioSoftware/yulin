import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimLogsLogStream } from "../stream/sim-logs-log-stream.js";
import { SimLogsLogStreamStore } from "../stream/sim-logs-log-stream-store.js";
import { SimLogsMetricFilterStore } from "../metric/sim-logs-metric-filter-store.js";
import { SimLogsSubscriptionFilterStore } from "../subscription/sim-logs-subscription-filter-store.js";
import {
  simLogsLogGroupArn,
  simLogsLogGroupWildcardArn,
  simLogsLogStreamArn,
} from "./sim-logs-arn.js";
import { simLogsLogGroupTags } from "./sim-logs-log-group-tags.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import { SimLogsEventExpiry } from "./sim-logs-event-expiry.js";

interface SimLogsLogGroupProperties {
  readonly logGroupName: string;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly creationTime: number;

  /** The simulated time the group's events age on. */
  readonly clock: SimClock;

  /**
   * The tags the group is created with.
   */
  readonly tags?: Readonly<Record<string, string>> | undefined;
}

/**
 * One log group in a simulated CloudWatch Logs, and the streams it holds.
 *
 * A group carries two ARNs because real CloudWatch Logs reports two. The one
 * ending in `:*` is what `DescribeLogGroups` has always returned as `arn` and
 * what a policy is written against; `logGroupArn` is the later field that names
 * the group alone.
 */
export class SimLogsLogGroup {
  readonly logGroupName: string;
  readonly logGroupArn: string;
  readonly arn: string;
  readonly creationTime: number;

  /**
   * The subscription filters watching this group, which deliver what is
   * written to it onward.
   */
  readonly subscriptionFilters = new SimLogsSubscriptionFilterStore();

  /**
   * The metric filters watching this group, which turn what is written to it
   * into CloudWatch metric datapoints.
   */
  readonly metricFilters = new SimLogsMetricFilterStore();

  /**
   * The tags this group holds.
   */
  readonly tags = simLogsLogGroupTags();

  readonly #streams: SimLogsLogStreamStore;
  readonly #expiry: SimLogsEventExpiry;

  constructor(properties: SimLogsLogGroupProperties) {
    const { logGroupName, accountRegionScope } = properties;

    this.logGroupName = logGroupName;
    this.creationTime = properties.creationTime;
    this.tags.apply(properties.tags ?? {});
    this.logGroupArn = simLogsLogGroupArn(accountRegionScope, logGroupName);
    this.arn = simLogsLogGroupWildcardArn(accountRegionScope, logGroupName);
    this.#expiry = new SimLogsEventExpiry(properties.clock);
    this.#streams = new SimLogsLogStreamStore({
      arnOf: (logStreamName): string =>
        simLogsLogStreamArn(accountRegionScope, logGroupName, logStreamName),
      expiry: this.#expiry,
    });
  }

  /**
   * How long events in this group are kept, or undefined where nothing has set
   * it and they are kept forever.
   */
  get retentionInDays(): number | undefined {
    return this.#expiry.retentionInDays;
  }

  /**
   * Every stream in this group, in creation order.
   */
  get streams(): readonly SimLogsLogStream[] {
    return this.#streams.all;
  }

  /**
   * How many bytes of log data this group holds across its streams.
   */
  get storedBytes(): number {
    return this.streams.reduce(
      (total, stream) => total + stream.storedBytes,
      0,
    );
  }

  /**
   * The timestamp of the oldest event this group still keeps.
   */
  get oldestKeptTimestamp(): number {
    return this.#expiry.oldestKept();
  }

  /**
   * Set how long events in this group are kept.
   *
   * What has already expired goes first. A longer retention brings none of it
   * back.
   */
  setRetention(retentionInDays: number | undefined): void {
    for (const stream of this.streams) {
      stream.dropExpired();
    }

    this.#expiry.setRetention(retentionInDays);
  }

  /**
   * Make a stream in this group.
   */
  createStream(logStreamName: string, creationTime: number): SimLogsLogStream {
    return this.#streams.create(logStreamName, creationTime);
  }

  /**
   * Find a stream in this group by name.
   */
  findStream(logStreamName: string): SimLogsLogStream | undefined {
    return this.#streams.find(logStreamName);
  }

  /**
   * Get a stream in this group, refusing one that is not there.
   */
  requireStream(logStreamName: string): SimLogsLogStream {
    return this.#streams.require(logStreamName);
  }

  /**
   * Remove a stream in this group, and the events it holds with it.
   */
  deleteStream(logStreamName: string): void {
    this.#streams.delete(logStreamName);
  }
}
