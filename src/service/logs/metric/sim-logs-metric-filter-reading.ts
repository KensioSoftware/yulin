import type { SimLogsPatternMatch } from "../event/pattern/sim-logs-structured-pattern.js";
import type { SimLogsMetricDatapoint } from "./sim-logs-metric-datapoint.js";
import type { SimLogsMetricTransformation } from "./sim-logs-metric-transformation.js";

/**
 * One datapoint a metric filter's matched event had no number for.
 */
export interface SimLogsMetricFilterSkip {
  readonly metricNamespace: string;
  readonly metricName: string;
  readonly reason: string;
}

/**
 * What a batch of log events publishes through a metric filter.
 */
export interface SimLogsMetricFilterReading {
  readonly datapoints: readonly SimLogsMetricDatapoint[];
  readonly skipped: readonly SimLogsMetricFilterSkip[];
}

/**
 * An event a filter matched, and what its pattern read from it.
 */
export interface SimLogsMatchedEvent {
  readonly match: SimLogsPatternMatch;
  readonly ingestionTime: number;
}

/**
 * What one transformation publishes for the events a filter matched.
 */
export function readSimLogsMatchedEvents(
  transformation: SimLogsMetricTransformation,
  events: readonly SimLogsMatchedEvent[],
): SimLogsMetricFilterReading {
  const { metricNamespace, metricName, metricValue } = transformation;
  const datapoints: SimLogsMetricDatapoint[] = [];
  const skipped: SimLogsMetricFilterSkip[] = [];

  for (const { match, ingestionTime } of events) {
    const datapoint = transformation.matched(match, ingestionTime);

    if (datapoint === undefined) {
      skipped.push({
        metricNamespace,
        metricName,
        reason: `The matched log event has no number at ${metricValue}.`,
      });
    } else {
      datapoints.push(datapoint);
    }
  }

  return { datapoints, skipped };
}
