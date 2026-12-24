import { SimSqsResourceNotFoundException } from "../error/sim-sqs-limit.error.js";
import { SimSqsInvalidParameterValue } from "../error/sim-sqs.error.js";
import type { SimSqsQueue } from "../queue/sim-sqs-queue.js";
import type { SimSqsQueueStore } from "../queue/sim-sqs-queue-store.js";

/**
 * Refuse a message move real SQS would not start.
 *
 * The source has to be another queue's dead-letter queue. A destination, when
 * the request names one, has to be some other queue of the same type.
 */
export function assertMessagesMovable(
  queues: SimSqsQueueStore,
  source: SimSqsQueue,
  destinationArn: string | undefined,
): void {
  if (queues.redrivingTo(source.arn.value).length === 0) {
    throw new SimSqsInvalidParameterValue(
      "Source queue must be configured as a Dead Letter Queue.",
    );
  }

  if (destinationArn === undefined) {
    return;
  }

  const destination = queues.findByArn(destinationArn);

  if (destination === undefined) {
    throw new SimSqsResourceNotFoundException(
      "The resource that you specified for the DestinationArn parameter " +
        "doesn't exist.",
    );
  }

  if (
    destination === source ||
    destination.name.isFifo !== source.name.isFifo
  ) {
    throw new SimSqsInvalidParameterValue(
      `Value ${destinationArn} for parameter DestinationArn is invalid. ` +
        `Reason: The destination must be a different queue of the same type ` +
        `as the source queue.`,
    );
  }
}
