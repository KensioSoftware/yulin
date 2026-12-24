import type { BackgroundScheduler } from "../../../util/background/background.js";
import { SimSqsUnsupportedOperation } from "../error/sim-sqs.error.js";
import { simSqsMoveTaskHandle } from "../command/redrive/sim-sqs-message-move-input.js";
import type { SimSqsMessageMoveTaskEntry } from "../command/redrive/redrive.command.js";
import type { SimSqsMessage } from "../message/sim-sqs-message.js";
import type { SimSqsQueue } from "../queue/sim-sqs-queue.js";
import type { SimSqsMessageMoveDestinations } from "./sim-sqs-message-move-destinations.js";

const millisecondsPerSecond = 1000;

interface SimSqsMessageMoveTaskProperties {
  readonly clock: BackgroundScheduler;
  readonly source: SimSqsQueue;
  readonly destinations: SimSqsMessageMoveDestinations;
  readonly messagesPerSecond: number | undefined;
}

/**
 * One task moving messages off a dead-letter queue.
 *
 * It runs in the background, starting after the request that created it has
 * been answered. A task with no rate of its own moves everything in one go. A
 * task with one moves that many messages, then as many again for each second
 * the simulation's clock advances.
 *
 * It moves no more than the queue could hand out when it started, and stops
 * early when nothing on the queue can be received.
 */
export class SimSqsMessageMoveTask {
  public readonly handle: string;

  private readonly clock: BackgroundScheduler;
  private readonly source: SimSqsQueue;
  private readonly destinations: SimSqsMessageMoveDestinations;
  private readonly messagesPerSecond: number | undefined;
  private readonly startedAt: Date;
  private readonly toMove: number;
  private status = "RUNNING";
  private moved = 0;
  private failureReason: string | undefined;

  /**
   * Move one second's worth of messages, and come back for more in another
   * second when there are any.
   */
  private readonly run = async (): Promise<void> => {
    await this.clock.sequence();

    if (!this.isRunning) {
      return;
    }

    const now = this.clock.now();
    const remaining = this.toMove - this.moved;
    const batch = this.source.receivable(
      now,
      Math.min(this.messagesPerSecond ?? remaining, remaining),
    );

    for (const message of batch) {
      if (!this.move(message, now)) {
        return;
      }
    }

    if (batch.length === 0 || this.moved >= this.toMove) {
      this.status = "COMPLETED";
      return;
    }

    this.clock.scheduleAt(
      new Date(now.getTime() + millisecondsPerSecond),
      this.run,
    );
  };

  constructor(properties: SimSqsMessageMoveTaskProperties) {
    this.clock = properties.clock;
    this.source = properties.source;
    this.destinations = properties.destinations;
    this.messagesPerSecond = properties.messagesPerSecond;
    this.startedAt = this.clock.now();
    this.toMove = this.source.receivable(this.startedAt, Infinity).length;
    this.handle = simSqsMoveTaskHandle(this.source.arn.value);
  }

  /** Whether the task still has messages to move. */
  get isRunning(): boolean {
    return this.status === "RUNNING";
  }

  /**
   * Set the task going in the background.
   */
  start(): void {
    this.clock.schedule(this.run);
  }

  /**
   * Stop the task where it is, and answer with how many messages it moved.
   * They stay where they were moved to.
   */
  cancel(): number {
    if (!this.isRunning) {
      throw new SimSqsUnsupportedOperation(
        "Only active tasks can be cancelled.",
      );
    }

    this.status = "CANCELLED";
    this.clock.cancelScheduled(this.run);

    return this.moved;
  }

  /**
   * This task as ListMessageMoveTasks reports it.
   */
  reported(): SimSqsMessageMoveTaskEntry {
    return {
      TaskHandle: this.isRunning ? this.handle : undefined,
      Status: this.status,
      SourceArn: this.source.arn.value,
      DestinationArn: this.destinations.destinationArn,
      MaxNumberOfMessagesPerSecond: this.messagesPerSecond,
      ApproximateNumberOfMessagesMoved: this.moved,
      ApproximateNumberOfMessagesToMove: this.toMove,
      FailureReason: this.failureReason,
      StartedTimestamp: this.startedAt.getTime(),
    };
  }

  /**
   * Move one message, or fail the task when it has nowhere to go.
   */
  private move(message: SimSqsMessage, now: Date): boolean {
    const destination = this.destinations.queueFor(message, this.source);

    if ("failureReason" in destination) {
      this.status = "FAILED";
      this.failureReason = destination.failureReason;

      return false;
    }

    this.source.removeMessage(message, now);
    destination.intake.accept(message.redriven(now), undefined, now);
    this.moved += 1;

    return true;
  }
}
