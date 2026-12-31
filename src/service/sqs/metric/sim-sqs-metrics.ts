import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimCloudWatchServiceWriter } from "../../cloudwatch/write/sim-cloudwatch-service-writer.js";
import type { SimSqsQueue } from "../queue/sim-sqs-queue.js";
import type { SimSqsQueueStore } from "../queue/sim-sqs-queue-store.js";
import {
  SimSqsQueueGauge,
  simSqsGaugeReadings,
} from "./sim-sqs-queue-gauges.js";

const namespace = "AWS/SQS";

interface SimSqsMetricsProperties {
  readonly writer: SimCloudWatchServiceWriter | undefined;
  readonly queues: SimSqsQueueStore;
  readonly clock: SimClock;
}

/**
 * What the queues of one simulated SQS scope publish about themselves.
 *
 * Real SQS publishes these without being asked and without a caller needing any
 * permission. They go in through simulated CloudWatch's service writer, because
 * `PutMetricData` refuses the `AWS/SQS` namespace.
 *
 * An SQS built on its own, outside a `SimAws` instance, has no CloudWatch to
 * publish into.
 */
export class SimSqsMetrics {
  private readonly writer: SimCloudWatchServiceWriter | undefined;
  private readonly queues: SimSqsQueueStore;
  private readonly clock: SimClock;

  constructor(properties: SimSqsMetricsProperties) {
    this.writer = properties.writer;
    this.queues = properties.queues;
    this.clock = properties.clock;
  }

  /**
   * Start reporting a new queue's depth.
   */
  created(queue: SimSqsQueue): void {
    for (const reading of simSqsGaugeReadings) {
      this.writer?.observe({
        namespace,
        metricName: reading.metricName,
        dimensions: dimensionsOf(queue),
        unit: reading.unit,
        gauge: new SimSqsQueueGauge({
          history: queue.history,
          reading,
          refresh: (): void => {
            this.queues.applyLifecycle(this.clock.now());
          },
        }),
      });
    }
  }

  /**
   * Count a message a send put on a queue.
   *
   * A move to a dead-letter queue is not a send, and real SQS leaves it out of
   * this metric.
   */
  sent(queue: SimSqsQueue): void {
    this.count(queue, "NumberOfMessagesSent", 1);
  }

  /**
   * Count the messages one receive handed out, which can be none.
   */
  received(queue: SimSqsQueue, messages: number): void {
    this.count(queue, "NumberOfMessagesReceived", messages);
  }

  /**
   * Count a delete the queue accepted.
   *
   * Real SQS counts every one, including a second delete of the same message.
   */
  deleted(queue: SimSqsQueue): void {
    this.count(queue, "NumberOfMessagesDeleted", 1);
  }

  private count(queue: SimSqsQueue, metricName: string, value: number): void {
    this.writer?.publish([
      {
        namespace,
        metricName,
        dimensions: dimensionsOf(queue),
        value,
        unit: "Count",
      },
    ]);
  }
}

function dimensionsOf(
  queue: SimSqsQueue,
): readonly { readonly Name: string; readonly Value: string }[] {
  return [{ Name: "QueueName", Value: queue.name.value }];
}
