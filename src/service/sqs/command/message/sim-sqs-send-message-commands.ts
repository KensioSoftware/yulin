import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import type { SimSqsMessageWriter } from "../../message/sim-sqs-message-writer.js";
import type { SimSqsMetrics } from "../../metric/sim-sqs-metrics.js";
import type { SimSqsQueue } from "../../queue/sim-sqs-queue.js";
import type { SimSqsAcceptedSend } from "../../queue/sim-sqs-deduplication-window.js";
import type { SimSqsQueueAccess } from "../queue/sim-sqs-queue-access.js";
import { requireBatchEntries, runBatch } from "./sim-sqs-batch-entries.js";
import { assertBatchSize } from "./sim-sqs-batch-size.js";
import type { SimSqsSenders } from "./sim-sqs-senders.js";
import {
  sentMessageAttributesDigest,
  sentMessageWrite,
} from "./sim-sqs-sent-message.js";
import type {
  SimSendMessageBatchCommand,
  SimSendMessageBatchCommandOutput,
  SimSendMessageCommand,
  SimSendMessageCommandOutput,
  SimSqsSendMessageBatchResultEntry,
  SimSqsSentMessage,
} from "./send.command.js";

/**
 * Real SQS authorizes a batch send as `sqs:SendMessage`. There is no
 * `sqs:SendMessageBatch` action, so a policy naming one grants nothing.
 */
const messageSendAction = "sqs:SendMessage";

interface SimSqsSendMessageCommandsProperties {
  readonly access: SimSqsQueueAccess;
  readonly writer: SimSqsMessageWriter;
  readonly senders: SimSqsSenders;
  readonly metrics: SimSqsMetrics;
}

/**
 * The commands that put messages on a queue.
 */
export class SimSqsSendMessageCommands {
  private readonly access: SimSqsQueueAccess;
  private readonly writer: SimSqsMessageWriter;
  private readonly senders: SimSqsSenders;
  private readonly metrics: SimSqsMetrics;

  constructor(properties: SimSqsSendMessageCommandsProperties) {
    this.access = properties.access;
    this.writer = properties.writer;
    this.senders = properties.senders;
    this.metrics = properties.metrics;
  }

  /**
   * Send one message.
   */
  send(
    command: SimSendMessageCommand,
    options?: SimSqsRequestOptions,
  ): SimSendMessageCommandOutput {
    const { queue, caller } = this.access.reachByUrl(
      messageSendAction,
      command.input.QueueUrl,
      options,
    );

    return {
      $metadata: {},
      ...this.write(queue, command.input, this.senders.idOf(caller)),
    };
  }

  /**
   * Send up to ten messages at once.
   *
   * A message one entry cannot send is reported in `Failed` while the rest of the
   * batch goes through, as real SQS reports it.
   */
  sendBatch(
    command: SimSendMessageBatchCommand,
    options?: SimSqsRequestOptions,
  ): SimSendMessageBatchCommandOutput {
    const { queue, caller } = this.access.reachByUrl(
      messageSendAction,
      command.input.QueueUrl,
      options,
    );
    const entries = requireBatchEntries(command.input.Entries, "SendMessage");

    assertBatchSize(command.input.Entries);

    const senderId = this.senders.idOf(caller);

    const outcome = runBatch(
      entries,
      (entry, id): SimSqsSendMessageBatchResultEntry => ({
        Id: id,
        ...this.write(queue, entry, senderId),
      }),
    );

    return {
      $metadata: {},
      Successful: outcome.successful,
      Failed: outcome.failed,
    };
  }

  /**
   * Write one message, and answer with what a send reports about it.
   */
  private write(
    queue: SimSqsQueue,
    sent: SimSqsSentMessage,
    senderId: string | undefined,
  ): Omit<SimSqsSendMessageBatchResultEntry, "Id"> {
    const { message, accepted } = this.writer.write(
      queue,
      sentMessageWrite(sent, senderId),
    );

    // A duplicate on a FIFO queue is answered with the id of the message it
    // repeats, and nothing was added to the queue to count.
    if (accepted.messageId === message.messageId) {
      this.metrics.sent(queue);
    }

    return {
      MessageId: accepted.messageId,
      MD5OfMessageBody: message.body.digest,
      MD5OfMessageAttributes: sentMessageAttributesDigest(message),
      ...sequenceNumberOf(accepted),
    };
  }
}

/**
 * The sequence number a send reports, which only a FIFO queue gives a message.
 * A standard queue's response leaves the field out.
 */
function sequenceNumberOf(accepted: SimSqsAcceptedSend): {
  SequenceNumber?: string;
} {
  if (accepted.sequenceNumber === undefined) {
    return {};
  }

  return { SequenceNumber: accepted.sequenceNumber };
}
