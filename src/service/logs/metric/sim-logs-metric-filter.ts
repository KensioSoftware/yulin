import type { SimLogsStoredEvent } from "../event/sim-logs-event.js";
import { SimLogsFilterPattern } from "../event/sim-logs-filter-pattern.js";
import type { SimLogsMetricDatapoint } from "./sim-logs-metric-datapoint.js";
import {
  readSimLogsMatchedEvents,
  type SimLogsMatchedEvent,
  type SimLogsMetricFilterReading,
  type SimLogsMetricFilterSkip,
} from "./sim-logs-metric-filter-reading.js";
import type { SimLogsMetricTransformation } from "./sim-logs-metric-transformation.js";

/**
 * How long a metric filter's aggregation period is.
 *
 * Real CloudWatch Logs aggregates and reports a filter's metric every minute,
 * and the default value is what it reports for a minute that took log events
 * and matched none of them.
 */
const periodMilliseconds = 60_000;

interface SimLogsMetricFilterProperties {
  readonly filterName: string;
  readonly logGroupName: string;
  readonly filterPattern: string | undefined;
  readonly transformations: readonly SimLogsMetricTransformation[];
  readonly creationTime: number;
}

/**
 * One metric filter on a log group.
 *
 * The pattern is compiled once, when the filter is put, the way a subscription
 * filter's is. A pattern this simulator cannot read is refused there rather
 * than on the first event that happens to arrive.
 */
export class SimLogsMetricFilter {
  readonly filterName: string;
  readonly logGroupName: string;
  readonly filterPatternText: string;
  readonly transformations: readonly SimLogsMetricTransformation[];
  readonly creationTime: number;

  readonly #pattern: SimLogsFilterPattern;

  /**
   * The most recent period this filter matched something in.
   *
   * One period is remembered rather than all of them, so a filter cannot grow
   * without bound over a long run. It is what stops a second write in a minute
   * a match already landed in from publishing a default value over the top.
   */
  #matchedPeriod: number | undefined;

  constructor(properties: SimLogsMetricFilterProperties) {
    this.filterName = properties.filterName;
    this.logGroupName = properties.logGroupName;
    this.filterPatternText = properties.filterPattern ?? "";
    this.transformations = properties.transformations;
    this.creationTime = properties.creationTime;
    this.#pattern = new SimLogsFilterPattern(properties.filterPattern);

    for (const transformation of this.transformations) {
      transformation.checkPattern(this.#pattern);
    }
  }

  /**
   * Whether this filter's pattern carries a regular expression.
   */
  get hasRegex(): boolean {
    return this.#pattern.hasRegex;
  }

  /**
   * The datapoints a batch of log events publishes through this filter.
   *
   * A matching event publishes one datapoint per transformation, stamped with
   * the instant CloudWatch Logs took it. One whose value is read from a field
   * the event has no number in publishes nothing, and is reported as skipped.
   *
   * A default value is published once for a period that took events and
   * matched none of them, rather than once per event that missed. That is what
   * real CloudWatch Logs reports: a minute with two records and one match
   * counts one, and a minute with two records and no match reports the default
   * once. Publishing per event would inflate `SampleCount` and change what an
   * alarm over the metric decides.
   */
  datapoints(
    events: readonly SimLogsStoredEvent[],
  ): SimLogsMetricFilterReading {
    const datapoints: SimLogsMetricDatapoint[] = [];
    const skipped: SimLogsMetricFilterSkip[] = [];

    for (const [period, inPeriod] of byPeriod(events)) {
      const matched = this.matched(inPeriod);

      if (matched.length === 0) {
        datapoints.push(...this.defaults(period));
        continue;
      }

      this.#matchedPeriod = period;

      for (const transformation of this.transformations) {
        const reading = readSimLogsMatchedEvents(transformation, matched);

        datapoints.push(...reading.datapoints);
        skipped.push(...reading.skipped);
      }
    }

    return { datapoints, skipped };
  }

  /**
   * The events this filter matches, with what its pattern read from each.
   */
  private matched(
    events: readonly SimLogsStoredEvent[],
  ): readonly SimLogsMatchedEvent[] {
    return events.flatMap((event) => {
      const match = this.#pattern.match(event.message);

      if (match === undefined) {
        return [];
      }

      return { match, ingestionTime: event.ingestionTime };
    });
  }

  /**
   * What a period of events that matched nothing publishes.
   */
  private defaults(period: number): readonly SimLogsMetricDatapoint[] {
    if (this.#matchedPeriod === period) {
      return [];
    }

    return this.transformations
      .map((transformation) => transformation.unmatched(period))
      .filter((datapoint) => datapoint !== undefined);
  }
}

/**
 * A batch's events grouped into the aggregation periods they were taken in.
 */
function byPeriod(
  events: readonly SimLogsStoredEvent[],
): ReadonlyMap<number, readonly SimLogsStoredEvent[]> {
  return Map.groupBy(
    events,
    (event) =>
      Math.floor(event.ingestionTime / periodMilliseconds) * periodMilliseconds,
  );
}
