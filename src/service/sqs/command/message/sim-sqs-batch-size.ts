import { SimSqsBatchRequestTooLong } from "../../error/sim-sqs-limit.error.js";
import { simSqsMaximumMessageBytes } from "../../queue/sim-sqs-queue-attribute-specs.js";
import type { SimSqsSentMessage } from "./send.command.js";
import { sentMessageBytes } from "./sim-sqs-sent-message.js";

/**
 * Refuse a batch whose messages come to more than one message may hold.
 */
export function assertBatchSize(
  entries: readonly SimSqsSentMessage[] = [],
): void {
  const bytes = entries.reduce(
    (total, entry) => total + sentMessageBytes(entry),
    0,
  );

  if (bytes > simSqsMaximumMessageBytes) {
    throw new SimSqsBatchRequestTooLong(
      `Batch requests cannot be longer than ` +
        `${String(simSqsMaximumMessageBytes)} bytes. You have sent ` +
        `${String(bytes)} bytes.`,
    );
  }
}
