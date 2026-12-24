import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import { simSqsIntegerParameter } from "../../error/sim-sqs-integer-parameter.js";
import { SimSqsMessageNotInflight } from "../../error/sim-sqs.error.js";
import type { SimSqsQueue } from "../../queue/sim-sqs-queue.js";
import type { SimSqsQueueAccess } from "../queue/sim-sqs-queue-access.js";
import { SimSqsMessageHandles } from "./sim-sqs-message-handles.js";
import { requireBatchEntries, runBatch } from "./sim-sqs-batch-entries.js";
import type {
  SimChangeMessageVisibilityBatchCommand,
  SimChangeMessageVisibilityBatchCommandOutput,
  SimChangeMessageVisibilityCommand,
  SimChangeMessageVisibilityCommandOutput,
  SimSqsVisibilityChange,
} from "./consume.command.js";

const maximumVisibilityTimeoutSeconds = 43_200;

/**
 * Real SQS authorizes a batch change as the singular action too. There is no
 * `sqs:ChangeMessageVisibilityBatch` action.
 */
const visibilityAction = "sqs:ChangeMessageVisibility";

interface SimSqsChangeMessageVisibilityProperties {
  readonly access: SimSqsQueueAccess;
  readonly clock: BackgroundScheduler;
}

/**
 * The ChangeMessageVisibility and ChangeMessageVisibilityBatch commands.
 *
 * The new timeout runs from now rather than from when the message was received,
 * as it does on real SQS, so a consumer part way through a slow handler asks for
 * the time it still needs. A timeout of zero gives the message straight back to
 * the queue.
 */
export class SimSqsChangeMessageVisibility {
  private readonly access: SimSqsQueueAccess;
  private readonly clock: BackgroundScheduler;
  private readonly handles: SimSqsMessageHandles;

  constructor(properties: SimSqsChangeMessageVisibilityProperties) {
    this.access = properties.access;
    this.clock = properties.clock;
    this.handles = new SimSqsMessageHandles({ clock: properties.clock });
  }

  /**
   * Change how much longer one received message stays hidden.
   */
  handle(
    command: SimChangeMessageVisibilityCommand,
    options?: SimSqsRequestOptions,
  ): SimChangeMessageVisibilityCommandOutput {
    const queue = this.access.requireByUrl(
      visibilityAction,
      command.input.QueueUrl,
      options,
    );

    this.change(queue, command.input);

    return { $metadata: {} };
  }

  /**
   * Change how much longer up to ten received messages stay hidden, each with
   * a timeout of its own.
   */
  handleBatch(
    command: SimChangeMessageVisibilityBatchCommand,
    options?: SimSqsRequestOptions,
  ): SimChangeMessageVisibilityBatchCommandOutput {
    const queue = this.access.requireByUrl(
      visibilityAction,
      command.input.QueueUrl,
      options,
    );
    const { successful, failed } = runBatch(
      requireBatchEntries(command.input.Entries, "ChangeMessageVisibility"),
      (entry, id) => {
        this.change(queue, entry);

        return { Id: id };
      },
    );

    return { $metadata: {}, Successful: successful, Failed: failed };
  }

  private change(queue: SimSqsQueue, change: SimSqsVisibilityChange): void {
    const timeout = simSqsIntegerParameter({
      name: "VisibilityTimeout",
      value: change.VisibilityTimeout,
      minimum: 0,
      maximum: maximumVisibilityTimeoutSeconds,
    });
    const receiptHandle = SimSqsMessageHandles.required(change.ReceiptHandle);
    const changedAt = this.clock.now();
    const message = this.handles.message(queue, receiptHandle);

    this.handles.assertChangeable(queue, message, receiptHandle);

    if (!message.isInFlightAt(changedAt)) {
      throw new SimSqsMessageNotInflight(
        "The message referred to isn't in flight: its visibility timeout has " +
          "already lapsed, so there is none left to change",
      );
    }

    queue.hideMessage(message, changedAt, timeout);
  }
}
