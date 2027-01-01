import {
  type SimSqsQueueDepth,
  simSqsQueueDepthAt,
} from "../metric/sim-sqs-queue-depth.js";
import type { SimSqsMessage } from "./sim-sqs-message.js";
import { simSqsFifoReceivable } from "./sim-sqs-fifo-receivable.js";

/**
 * How many messages a queue holds in each of the states SQS counts separately.
 */
export interface SimSqsMessageCounts {
  readonly visible: number;
  readonly inFlight: number;
  readonly delayed: number;
}

/**
 * The messages of one simulated queue, and the receipt handles it has issued.
 *
 * Handles are kept here rather than on the messages because a handle outlives
 * the message it names: a consumer deleting an already deleted message is
 * accepted by real SQS, and a handle the queue never issued is not. Only a store
 * of what has been issued can tell those two apart.
 */
export class SimSqsMessageStore {
  private readonly messages = new Set<SimSqsMessage>();
  private readonly handles = new Map<string, SimSqsMessage>();
  private readonly fifo: boolean;

  /**
   * Hold the messages of a standard queue, or of a FIFO queue when `fifo` is
   * set, which changes which messages can be received.
   */
  constructor(fifo: boolean) {
    this.fifo = fifo;
  }

  /**
   * Take a newly sent message.
   */
  add(message: SimSqsMessage): void {
    this.messages.add(message);
  }

  /**
   * Forget the messages whose retention period has run out.
   *
   * Real SQS drops a message once it has been on the queue longer than the
   * retention period, so advancing simulated time past it loses the message here
   * too rather than keeping it forever.
   */
  dropExpired(instant: Date, retentionSeconds: number): void {
    for (const message of this.messages) {
      if (message.hasExpiredBy(instant, retentionSeconds)) {
        this.messages.delete(message);
      }
    }
  }

  /**
   * The messages that can be received at an instant, oldest first, or in
   * message group order for a FIFO queue.
   */
  receivable(instant: Date, limit: number): readonly SimSqsMessage[] {
    if (this.fifo) {
      return simSqsFifoReceivable([...this.messages], instant).slice(0, limit);
    }

    return this.messages
      .values()
      .filter((message) => message.isVisibleAt(instant))
      .take(limit)
      .toArray();
  }

  /**
   * Whether a message is still on the queue, rather than deleted, purged,
   * expired or moved.
   */
  holds(message: SimSqsMessage): boolean {
    return this.messages.has(message);
  }

  /**
   * When the earliest message that cannot be received yet becomes receivable,
   * or nothing when every message here is receivable already.
   */
  nextAvailability(instant: Date): Date | undefined {
    const pending = [...this.messages]
      .filter((message) => !message.isVisibleAt(instant))
      .map((message) => message.availableFrom.getTime());

    if (pending.length === 0) {
      return undefined;
    }

    return new Date(Math.min(...pending));
  }

  /**
   * The messages that have used up their receives and are receivable again.
   *
   * These are the ones a redrive policy moves to the dead-letter queue. Being
   * visible again is the trigger: a message is only out of attempts once the
   * visibility timeout of its last receive has lapsed, and until then the
   * consumer holding it may still delete it.
   */
  exhausted(instant: Date, maxReceiveCount: number): readonly SimSqsMessage[] {
    return [...this.messages].filter(
      (message) =>
        message.isVisibleAt(instant) && message.receiveCount >= maxReceiveCount,
    );
  }

  /**
   * Record that a message was handed out under a receipt handle.
   */
  recordHandle(receiptHandle: string, message: SimSqsMessage): void {
    this.handles.set(receiptHandle, message);
  }

  /**
   * The message a receipt handle names, or undefined for a handle this queue
   * never issued.
   */
  forHandle(receiptHandle: string): SimSqsMessage | undefined {
    return this.handles.get(receiptHandle);
  }

  /**
   * Forget a deleted message.
   */
  remove(message: SimSqsMessage): void {
    this.messages.delete(message);
  }

  /**
   * Forget every message, as PurgeQueue does.
   */
  purge(): void {
    this.messages.clear();
  }

  /**
   * How many messages are in each state at an instant.
   */
  countsAt(instant: Date): SimSqsMessageCounts {
    return {
      visible: this.countWhere((message) => message.isVisibleAt(instant)),
      inFlight: this.countWhere((message) => message.isInFlightAt(instant)),
      delayed: this.countWhere((message) => message.isDelayedAt(instant)),
    };
  }

  /**
   * What the queue's metrics report for an instant, in milliseconds since the
   * epoch, if no request changes the messages before it.
   */
  depthAt(instant: number, retentionSeconds: number): SimSqsQueueDepth {
    return simSqsQueueDepthAt(this.messages, {
      instant,
      retentionSeconds,
      fifo: this.fifo,
    });
  }

  private countWhere(matches: (message: SimSqsMessage) => boolean): number {
    let count = 0;

    for (const message of this.messages) {
      if (matches(message)) {
        count += 1;
      }
    }

    return count;
  }
}
