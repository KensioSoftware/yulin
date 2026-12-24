import { SimSqsResourceNotFoundException } from "../error/sim-sqs-limit.error.js";
import { SimSqsUnsupportedOperation } from "../error/sim-sqs.error.js";
import type { SimSqsQueue } from "../queue/sim-sqs-queue.js";
import type { SimSqsMessageMoveTask } from "./sim-sqs-message-move-task.js";

/**
 * The message move tasks started on each dead-letter queue.
 *
 * They are held by queue rather than by ARN, so a queue recreated under the
 * same name starts with none.
 */
export class SimSqsMessageMoveTasks {
  private readonly started = new WeakMap<
    SimSqsQueue,
    SimSqsMessageMoveTask[]
  >();

  /**
   * The tasks of one queue, newest first.
   */
  of(queue: SimSqsQueue): readonly SimSqsMessageMoveTask[] {
    return this.started.get(queue) ?? [];
  }

  /**
   * The task a handle names.
   */
  require(
    queue: SimSqsQueue,
    handle: string | undefined,
  ): SimSqsMessageMoveTask {
    const task = this.of(queue).find((held) => held.handle === handle);

    if (task === undefined) {
      throw new SimSqsResourceNotFoundException("Task does not exist.");
    }

    return task;
  }

  /**
   * Hold a new task and set it going, refusing a second one while the first
   * is still running.
   */
  start(queue: SimSqsQueue, task: SimSqsMessageMoveTask): void {
    if (this.of(queue).some((held) => held.isRunning)) {
      throw new SimSqsUnsupportedOperation(
        "There is already a task running. Only one active task is allowed " +
          "for a source queue arn at a given time.",
      );
    }

    this.started.set(queue, [task, ...this.of(queue)]);
    task.start();
  }
}
