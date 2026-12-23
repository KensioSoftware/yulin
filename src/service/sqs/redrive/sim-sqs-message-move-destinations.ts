import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";
import type { SimSqsAuthorizer } from "../command/authorize/sim-sqs-authorizer.js";
import type { SimSqsMessage } from "../message/sim-sqs-message.js";
import type { SimSqsQueue } from "../queue/sim-sqs-queue.js";
import type { SimSqsQueueStore } from "../queue/sim-sqs-queue-store.js";

interface SimSqsMessageMoveDestinationsProperties {
  readonly queues: SimSqsQueueStore;
  readonly authorizer: SimSqsAuthorizer;
  readonly caller: SimAwsCaller;
  readonly destinationArn: string | undefined;
}

const absentQueue = {
  failureReason: "AWS.SimpleQueueService.NonExistentQueue",
} as const;

/**
 * Why a message move task stopped before it had moved everything.
 */
export interface SimSqsMessageMoveFailure {
  readonly failureReason: string;
}

/**
 * Where one message move task sends each message.
 *
 * That is the destination the task names, or the queue each message was moved
 * off when it names none. The task sends as the caller that started it.
 */
export class SimSqsMessageMoveDestinations {
  /** The one queue every message goes to, if the task names one. */
  public readonly destinationArn: string | undefined;

  private readonly queues: SimSqsQueueStore;
  private readonly authorizer: SimSqsAuthorizer;
  private readonly caller: SimAwsCaller;

  constructor(properties: SimSqsMessageMoveDestinationsProperties) {
    this.queues = properties.queues;
    this.authorizer = properties.authorizer;
    this.caller = properties.caller;
    this.destinationArn = properties.destinationArn;
  }

  /**
   * Refuse a caller that may not send to the queues a dead-letter queue is
   * about to be drained into.
   */
  assertSendable(deadLetterQueue: SimSqsQueue): void {
    const arns =
      this.destinationArn === undefined
        ? this.queues
            .redrivingTo(deadLetterQueue.arn.value)
            .map((queue) => queue.arn.value)
        : [this.destinationArn];

    for (const arn of arns) {
      this.authorizeSend(arn);
    }
  }

  /**
   * The queue one message goes to, or why the task cannot send it anywhere.
   * Deleting the dead-letter queue takes its messages with it.
   */
  queueFor(
    message: SimSqsMessage,
    deadLetterQueue: SimSqsQueue,
  ): SimSqsQueue | SimSqsMessageMoveFailure {
    if (this.queues.findByArn(deadLetterQueue.arn.value) !== deadLetterQueue) {
      return absentQueue;
    }

    const arn = this.destinationArn ?? message.deadLetterSourceArn;

    if (arn === undefined) {
      return { failureReason: "CouldNotDetermineMessageSource" };
    }

    const queue = this.queues.findByArn(arn);

    if (queue === undefined) {
      return absentQueue;
    }

    try {
      this.authorizeSend(arn);
    } catch (error) {
      if (error instanceof SimIamAccessDenied) {
        return { failureReason: "AccessDenied" };
      }

      throw error;
    }

    return queue;
  }

  private authorizeSend(queueArn: string): void {
    this.authorizer.authorizeQueue({
      action: "sqs:SendMessage",
      queueArn,
      queue: this.queues.findByArn(queueArn),
      options: { caller: this.caller },
    });
  }
}
