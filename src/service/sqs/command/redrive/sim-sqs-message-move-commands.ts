import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { simAwsCallerFor } from "../../../aws/caller/sim-aws-resolved-caller.js";
import type { SimSqsQueueStore } from "../../queue/sim-sqs-queue-store.js";
import { SimSqsMessageMoveDestinations } from "../../redrive/sim-sqs-message-move-destinations.js";
import { SimSqsMessageMoveTasks } from "../../redrive/sim-sqs-message-move-tasks.js";
import { assertMessagesMovable } from "../../redrive/sim-sqs-messages-movable.js";
import { SimSqsMessageMoveTask } from "../../redrive/sim-sqs-message-move-task.js";
import type { SimSqsAuthorizer } from "../authorize/sim-sqs-authorizer.js";
import { SimSqsQueueArnAccess } from "../queue/sim-sqs-queue-arn-access.js";
import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import {
  simSqsMoveRate,
  simSqsMoveTaskCount,
  simSqsMoveTaskSourceArn,
} from "./sim-sqs-message-move-input.js";
import type {
  SimCancelMessageMoveTaskCommand,
  SimCancelMessageMoveTaskCommandOutput,
  SimListMessageMoveTasksCommand,
  SimListMessageMoveTasksCommandOutput,
  SimStartMessageMoveTaskCommand,
  SimStartMessageMoveTaskCommandOutput,
} from "./redrive.command.js";

/**
 * What IAM authorizes a caller draining a dead-letter queue for, besides the
 * operation itself.
 */
const drainActions = [
  "sqs:ReceiveMessage",
  "sqs:DeleteMessage",
  "sqs:GetQueueAttributes",
] as const;

interface SimSqsMessageMoveCommandsProperties {
  readonly authorizer: SimSqsAuthorizer;
  readonly queues: SimSqsQueueStore;
  readonly clock: BackgroundScheduler;
}

/**
 * The commands that drain a dead-letter queue.
 */
export class SimSqsMessageMoveCommands {
  private readonly access: SimSqsQueueArnAccess;
  private readonly authorizer: SimSqsAuthorizer;
  private readonly queues: SimSqsQueueStore;
  private readonly clock: BackgroundScheduler;
  private readonly tasks = new SimSqsMessageMoveTasks();

  constructor(properties: SimSqsMessageMoveCommandsProperties) {
    this.access = new SimSqsQueueArnAccess(properties);
    this.authorizer = properties.authorizer;
    this.queues = properties.queues;
    this.clock = properties.clock;
  }

  /**
   * Start moving the messages of a dead-letter queue in the background.
   */
  start(
    command: SimStartMessageMoveTaskCommand,
    options?: SimSqsRequestOptions,
  ): SimStartMessageMoveTaskCommandOutput {
    const { SourceArn, DestinationArn: destinationArn } = command.input;
    const messagesPerSecond = simSqsMoveRate(
      command.input.MaxNumberOfMessagesPerSecond,
    );
    const { queue: source, caller } = this.access.reach(
      ["sqs:StartMessageMoveTask", ...drainActions],
      { name: "SourceArn", arn: SourceArn },
      options,
    );
    const destinations = new SimSqsMessageMoveDestinations({
      queues: this.queues,
      authorizer: this.authorizer,
      caller: simAwsCallerFor(caller),
      destinationArn,
    });

    destinations.assertSendable(source);
    assertMessagesMovable(this.queues, source, destinationArn);

    const task = new SimSqsMessageMoveTask({
      clock: this.clock,
      source,
      destinations,
      messagesPerSecond,
    });

    this.tasks.start(source, task);

    return { $metadata: {}, TaskHandle: task.handle };
  }

  /**
   * Stop a running task. The messages it has moved stay moved.
   */
  cancel(
    command: SimCancelMessageMoveTaskCommand,
    options?: SimSqsRequestOptions,
  ): SimCancelMessageMoveTaskCommandOutput {
    const { TaskHandle } = command.input;
    const { queue } = this.access.reach(
      ["sqs:CancelMessageMoveTask", ...drainActions],
      { name: "TaskHandle", arn: simSqsMoveTaskSourceArn(TaskHandle) },
      options,
    );
    const task = this.tasks.require(queue, TaskHandle);

    return { $metadata: {}, ApproximateNumberOfMessagesMoved: task.cancel() };
  }

  /**
   * List the latest tasks of a dead-letter queue, newest first.
   */
  list(
    command: SimListMessageMoveTasksCommand,
    options?: SimSqsRequestOptions,
  ): SimListMessageMoveTasksCommandOutput {
    const count = simSqsMoveTaskCount(command.input.MaxResults);
    const { queue } = this.access.reach(
      ["sqs:ListMessageMoveTasks", "sqs:GetQueueAttributes"],
      { name: "SourceArn", arn: command.input.SourceArn },
      options,
    );

    return {
      $metadata: {},
      Results: this.tasks
        .of(queue)
        .slice(0, count)
        .map((task) => task.reported()),
    };
  }
}
