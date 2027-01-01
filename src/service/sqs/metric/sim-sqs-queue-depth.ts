import type { SimSqsMessage } from "../message/sim-sqs-message.js";

/**
 * How many receives put a message to the back of a standard queue.
 *
 * AWS documents that a message received three or more times and never deleted
 * goes to the back, and that `ApproximateAgeOfOldestMessage` leaves it out.
 */
const poisonReceiveCount = 3;

/**
 * What one queue held at an instant, as its metrics count it.
 */
export interface SimSqsQueueDepth {
  readonly visible: number;
  readonly notVisible: number;

  /**
   * When the oldest message reached the queue, or undefined where every message
   * is one the age leaves out.
   */
  readonly oldestArrivedAt: number | undefined;

  /** Whether the queue held any message, a delayed one included. */
  readonly held: boolean;

  /**
   * The next instant any of this changes without a request changing it.
   */
  readonly changesAt: number;
}

interface SimSqsQueueDepthOptions {
  readonly instant: number;
  readonly retentionSeconds: number;
  readonly fifo: boolean;
}

/**
 * Work out what a queue's messages come to at an instant.
 *
 * Between requests a message changes state only by its visibility timeout
 * lapsing or its retention period running out. Both are instants it already
 * knows, and that is what makes `changesAt` an answer.
 */
export function simSqsQueueDepthAt(
  messages: Iterable<SimSqsMessage>,
  options: SimSqsQueueDepthOptions,
): SimSqsQueueDepth {
  const { instant, retentionSeconds, fifo } = options;
  const at = new Date(instant);
  let visible = 0;
  let notVisible = 0;
  let oldest = Infinity;
  let changesAt = Infinity;

  for (const message of messages) {
    const expiresAt = message.expiresAt(retentionSeconds).getTime();

    if (expiresAt <= instant) {
      continue;
    }

    changesAt = Math.min(changesAt, expiresAt);

    if (message.isVisibleAt(at)) {
      visible += 1;
    } else {
      changesAt = Math.min(changesAt, message.availableFrom.getTime());
    }

    if (message.isInFlightAt(at)) {
      notVisible += 1;
    }

    if (fifo || message.receiveCount < poisonReceiveCount) {
      oldest = Math.min(oldest, message.arrivedAt.getTime());
    }
  }

  return {
    visible,
    notVisible,
    oldestArrivedAt: Number.isFinite(oldest) ? oldest : undefined,
    held: Number.isFinite(changesAt),
    changesAt,
  };
}
