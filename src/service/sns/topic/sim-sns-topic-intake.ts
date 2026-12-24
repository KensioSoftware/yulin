import {
  SimSqsDeduplicationWindow,
  SimSqsSequenceNumbers,
} from "../../sqs/queue/sim-sqs-deduplication-window.js";
import type { SimSnsPublishedMessage } from "../message/sim-sns-published-message.js";

/**
 * What a publish is answered with, and the message left to deliver.
 */
export interface SimSnsAcceptedPublish {
  readonly messageId: string;
  readonly sequenceNumber?: string | undefined;

  /** Absent for a duplicate, which is accepted and not delivered. */
  readonly message?: SimSnsPublishedMessage | undefined;
}

/**
 * How one topic takes in what is published to it.
 *
 * A standard topic takes every message as it comes. A FIFO topic numbers each
 * message, and accepts one whose deduplication key it has seen in the last
 * five minutes without delivering it. Both rules are the ones a FIFO queue
 * applies, so the queue's own window and numbering are used.
 */
export class SimSnsTopicIntake {
  private readonly window = new SimSqsDeduplicationWindow();
  private readonly sequenceNumbers = new SimSqsSequenceNumbers();

  /**
   * Take in one published message.
   */
  accept(
    message: SimSnsPublishedMessage,
    instant: Date,
  ): SimSnsAcceptedPublish {
    const key = message.ordering.deduplicationKey;

    if (key === undefined) {
      return { messageId: message.messageId, message };
    }

    const duplicated = this.window.duplicated(key, instant);

    if (duplicated !== undefined) {
      return duplicated;
    }

    const sequenceNumber = this.sequenceNumbers.next();
    const { messageId } = message;

    this.window.remember(key, { messageId, sequenceNumber }, instant);

    return {
      messageId,
      sequenceNumber,
      message: message.withSequenceNumber(sequenceNumber),
    };
  }
}
