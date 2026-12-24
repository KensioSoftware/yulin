import type { SimSqsQueueStore } from "../../queue/sim-sqs-queue-store.js";
import type { SimSqsQueueAccess } from "../queue/sim-sqs-queue-access.js";
import { SimSqsQueuePage } from "../queue/sim-sqs-queue-page.js";
import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import type {
  SimListDeadLetterSourceQueuesCommand,
  SimListDeadLetterSourceQueuesCommandOutput,
} from "./redrive.command.js";

interface SimSqsDeadLetterSourceCommandsProperties {
  readonly access: SimSqsQueueAccess;
  readonly queues: SimSqsQueueStore;
}

/**
 * The ListDeadLetterSourceQueues command.
 */
export class SimSqsDeadLetterSourceCommands {
  private readonly access: SimSqsQueueAccess;
  private readonly queues: SimSqsQueueStore;

  constructor(properties: SimSqsDeadLetterSourceCommandsProperties) {
    this.access = properties.access;
    this.queues = properties.queues;
  }

  /**
   * List the queues whose redrive policy names a dead-letter queue, oldest
   * first. A queue nothing redrives to has none, and is answered as such.
   */
  list(
    command: SimListDeadLetterSourceQueuesCommand,
    options?: SimSqsRequestOptions,
  ): SimListDeadLetterSourceQueuesCommandOutput {
    const { input } = command;
    const queue = this.access.requireByUrl(
      "sqs:ListDeadLetterSourceQueues",
      input.QueueUrl,
      options,
    );
    const page = new SimSqsQueuePage(
      this.queues.redrivingTo(queue.arn.value),
      input,
    );

    return {
      $metadata: {},
      queueUrls: page.queues.map((source) => source.url),
      NextToken: page.nextToken,
    };
  }
}
