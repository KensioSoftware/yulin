import { createHash } from "node:crypto";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";
import type { SimSnsFifoTopicAttributes } from "../topic/sim-sns-fifo-topic-attributes.js";

/**
 * A message group id or deduplication id. Real SNS takes up to 128 printable
 * ASCII characters other than a space.
 */
const tokenPattern = /^[!-~]{1,128}$/u;

/**
 * What a publish asked for about a message's order and deduplication.
 */
export interface SimSnsRequestedOrdering {
  readonly messageGroupId: string | undefined;
  readonly deduplicationId: string | undefined;
}

/**
 * A message's place in order, and the key a FIFO topic deduplicates it by.
 *
 * Only a message published to a FIFO topic has a deduplication id.
 */
export interface SimSnsMessageOrdering {
  readonly messageGroupId?: string | undefined;
  readonly deduplicationId?: string | undefined;
  readonly deduplicationKey?: string | undefined;
  readonly sequenceNumber?: string | undefined;
}

/**
 * Check what a publish asks for about order against the topic it is for.
 *
 * A standard topic takes a message group, which it forwards to standard queues
 * for fair queueing, and refuses a deduplication id. A FIFO topic requires a
 * message group and a deduplication id, and takes the id from the body when it
 * deduplicates by content.
 */
export function simSnsCheckedOrdering(
  fifo: SimSnsFifoTopicAttributes | undefined,
  requested: SimSnsRequestedOrdering,
  body: string | undefined,
): SimSnsMessageOrdering {
  const messageGroupId = token("MessageGroupId", requested.messageGroupId);
  const requestedId = token(
    "MessageDeduplicationId",
    requested.deduplicationId,
  );

  if (fifo === undefined) {
    if (requestedId !== undefined) {
      throw invalid(
        "MessageDeduplicationId Reason: The request includes " +
          "MessageDeduplicationId parameter that is not valid for this topic " +
          "type",
      );
    }

    return { messageGroupId };
  }

  if (messageGroupId === undefined) {
    throw invalid("The MessageGroupId parameter is required for FIFO topics");
  }

  const deduplicationId = requestedId ?? contentDeduplicationId(fifo, body);

  return {
    messageGroupId,
    deduplicationId,
    deduplicationKey: JSON.stringify(
      fifo.throughputScope === "MessageGroup"
        ? ["MessageGroup", messageGroupId, deduplicationId]
        : ["Topic", deduplicationId],
    ),
  };
}

function contentDeduplicationId(
  fifo: SimSnsFifoTopicAttributes,
  body = "",
): string {
  if (!fifo.contentBasedDeduplication) {
    throw invalid(
      "The topic should either have ContentBasedDeduplication enabled or " +
        "MessageDeduplicationId provided explicitly",
    );
  }

  return createHash("sha256").update(body, "utf8").digest("hex");
}

function token(name: string, value: string | undefined): string | undefined {
  if (value !== undefined && !tokenPattern.test(value)) {
    throw invalid(
      `${name} Reason: The ${name} must be 1 to 128 alphanumeric or ` +
        `punctuation characters`,
    );
  }

  return value;
}

function invalid(reason: string): Error {
  return new SimSnsInvalidParameterException(`Invalid parameter: ${reason}`);
}
