import type { SimSqsMessageAttributes } from "./sim-sqs-message-attributes.js";
import type { SimSqsMessageBody } from "./sim-sqs-message-body.js";

/**
 * What places a message in order on a FIFO queue, and what a FIFO queue
 * deduplicates it by.
 *
 * A standard queue takes a message group too, for fair queueing, and none of
 * the other two.
 */
export interface SimSqsMessageOrdering {
  readonly messageGroupId?: string | undefined;
  readonly deduplicationId?: string | undefined;
  readonly sequenceNumber?: string | undefined;
}

/**
 * What a message is made with.
 */
export interface SimSqsMessageProperties {
  readonly messageId: string;
  readonly body: SimSqsMessageBody;
  readonly attributes: SimSqsMessageAttributes;
  readonly sentAt: Date;
  readonly visibleFrom: Date;
  readonly ordering: SimSqsMessageOrdering;
  readonly deadLetterSourceArn?: string | undefined;
  readonly traceHeader?: string | undefined;

  /** The unique id of the identity that sent the message, where it has one. */
  readonly senderId?: string | undefined;

  /** How often the message was received from a queue it was moved off. */
  readonly earlierReceives?: number | undefined;

  /**
   * When retention starts from, which is when the message was sent unless it
   * was moved to a FIFO dead-letter queue since.
   */
  readonly enqueuedAt?: Date | undefined;

  /**
   * When the message reached this queue, which is when it was sent unless it
   * was moved here from another one.
   */
  readonly arrivedAt?: Date | undefined;
}
