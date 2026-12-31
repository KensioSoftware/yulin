import type {
  SimCloudWatchGauge,
  SimCloudWatchGaugeRange,
  SimCloudWatchGaugeSample,
} from "../../cloudwatch/metric/sim-cloudwatch-gauge.js";
import type { SimCloudWatchUnit } from "../../cloudwatch/metric/sim-cloudwatch-unit.js";
import type { SimSqsQueueDepth } from "./sim-sqs-queue-depth.js";
import type { SimSqsQueueHistory } from "./sim-sqs-queue-history.js";

const millisecondsPerSecond = 1000;

/**
 * How one metric reads a queue's depth.
 */
export interface SimSqsGaugeReading {
  readonly metricName: string;
  readonly unit: SimCloudWatchUnit;

  /** Whether the metric is reported at all for a depth. */
  readonly isReported: (depth: SimSqsQueueDepth) => boolean;

  readonly value: (depth: SimSqsQueueDepth, sampledAt: number) => number;
}

/**
 * The levels real SQS publishes about a queue every minute.
 *
 * AWS documents what each one needs before it is reported. An active queue
 * reports its visible messages even at zero. The other two are reported only
 * while there is a message for them to count.
 *
 * https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-available-cloudwatch-metrics.html
 */
export const simSqsGaugeReadings: readonly SimSqsGaugeReading[] = [
  {
    metricName: "ApproximateNumberOfMessagesVisible",
    unit: "Count",
    isReported: () => true,
    value: ({ visible }) => visible,
  },
  {
    metricName: "ApproximateNumberOfMessagesNotVisible",
    unit: "Count",
    isReported: ({ notVisible }) => notVisible > 0,
    value: ({ notVisible }) => notVisible,
  },
  {
    metricName: "ApproximateAgeOfOldestMessage",
    unit: "Seconds",
    isReported: ({ oldestArrivedAt }) => oldestArrivedAt !== undefined,
    value: ({ oldestArrivedAt = 0 }, sampledAt) =>
      Math.floor((sampledAt - oldestArrivedAt) / millisecondsPerSecond),
  },
];

interface SimSqsQueueGaugeProperties {
  readonly history: SimSqsQueueHistory;
  readonly reading: SimSqsGaugeReading;

  /** Bring every queue in the scope up to date before one is read. */
  readonly refresh: () => void;
}

/**
 * One level of one queue, as simulated CloudWatch reads it.
 *
 * A deleted queue is no longer brought up to date. Its history ends where the
 * queue did, and the minutes before that can still be read.
 */
export class SimSqsQueueGauge implements SimCloudWatchGauge {
  private readonly history: SimSqsQueueHistory;
  private readonly reading: SimSqsGaugeReading;
  private readonly refresh: () => void;

  constructor(properties: SimSqsQueueGaugeProperties) {
    this.history = properties.history;
    this.reading = properties.reading;
    this.refresh = properties.refresh;
  }

  samplesWithin(
    range: SimCloudWatchGaugeRange,
  ): readonly SimCloudWatchGaugeSample[] {
    this.refresh();

    return this.history
      .minutesWithin(range.startTime, range.endTime)
      .filter(({ depth }) => this.reading.isReported(depth))
      .map(({ startedAt, sampledAt, depth }) => ({
        timestamp: startedAt,
        value: this.reading.value(depth, sampledAt),
      }));
  }

  lastSampledAt(): number | undefined {
    this.refresh();

    return this.history.lastMinuteWhere(this.reading.isReported);
  }
}
