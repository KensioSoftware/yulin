import { SimSqsInvalidParameterValue } from "../error/sim-sqs.error.js";
import type { SimSqsMessageStore } from "../message/sim-sqs-message-store.js";
import type { SimSqsQueue } from "./sim-sqs-queue.js";
import type { SimSqsQueueAttributeInput } from "./sim-sqs-queue-attributes.js";
import type { SimSqsQueueStore } from "./sim-sqs-queue-store.js";
import {
  type SimSqsRedrivePolicy,
  simSqsRedrivePolicyIn,
} from "./sim-sqs-redrive-policy.js";

interface SimSqsDeadLetterTargetsProperties {
  readonly queues: SimSqsQueueStore;
}

/**
 * The queue a redrive policy is being set on.
 */
export interface SimSqsDeadLetterSource {
  readonly arn: string;
  readonly isFifo: boolean;
}

/**
 * One queue's messages at an instant, as the thing a move works on.
 */
export interface SimSqsDeadLetterMove {
  readonly policy: SimSqsRedrivePolicy | undefined;

  /** The earliest the policy can have applied from. */
  readonly policySince: Date;

  readonly messages: SimSqsMessageStore;
  readonly sourceQueueArn: string;
  readonly instant: Date;
}

/**
 * How a queue reaches the dead-letter queue its redrive policy names.
 *
 * The target is resolved by whole ARN rather than by the name inside one, so an
 * ARN naming another Account or Region finds nothing. Real SQS requires a
 * dead-letter queue to be in the same Account and Region as its source queue,
 * and it has to exist before a policy can name it: a policy pointing at nothing
 * would look like a working dead-letter queue and lose messages instead.
 */
export class SimSqsDeadLetterTargets {
  private readonly queues: SimSqsQueueStore;

  constructor(properties: SimSqsDeadLetterTargetsProperties) {
    this.queues = properties.queues;
  }

  /**
   * Refuse a request whose redrive policy names a queue that is not there, one
   * of the other type, or one whose redrive allow policy leaves the source out.
   *
   * Real SQS requires a FIFO queue's dead-letter queue to be a FIFO queue, and
   * a standard queue's to be a standard queue. A request setting no redrive
   * policy names no dead-letter queue, so there is nothing to check.
   */
  assertRequestedTarget(
    requested: SimSqsQueueAttributeInput,
    source: SimSqsDeadLetterSource,
  ): void {
    const policy = simSqsRedrivePolicyIn(requested);

    if (policy === undefined) {
      return;
    }

    const target = this.find(policy);

    if (target === undefined) {
      throw new SimSqsInvalidParameterValue(
        `Value ${policy.value} for parameter RedrivePolicy is invalid. ` +
          `Reason: Dead letter target ${policy.deadLetterTargetArn} does not ` +
          `exist. A dead-letter queue has to be an existing queue in the same ` +
          `Account and Region as the queue redriving to it.`,
      );
    }

    if (target.name.isFifo !== source.isFifo) {
      throw new SimSqsInvalidParameterValue(
        `Value ${policy.value} for parameter RedrivePolicy is invalid. ` +
          `Reason: The dead-letter queue of a FIFO queue must also be a FIFO ` +
          `queue, and the dead-letter queue of a standard queue must also be ` +
          `a standard queue.`,
      );
    }

    if (target.attributes.redriveAllowPolicy?.permits(source.arn) === false) {
      throw new SimSqsInvalidParameterValue(
        `Value ${policy.value} for parameter RedrivePolicy is invalid. ` +
          `Reason: The RedriveAllowPolicy of ${policy.deadLetterTargetArn} ` +
          `does not allow ${source.arn} to use it as a dead-letter queue.`,
      );
    }
  }

  /**
   * Move the messages a queue has given up on to its dead-letter queue.
   *
   * A queue with no redrive policy gives up on nothing. A dead-letter queue
   * deleted since the policy was set leaves the messages where they are rather
   * than losing them, which is the safer of the two ways to be wrong about a
   * queue that is no longer there.
   */
  move(request: SimSqsDeadLetterMove): void {
    const { policy, messages, sourceQueueArn, instant } = request;

    if (policy === undefined) {
      return;
    }

    const target = this.find(policy);

    if (target === undefined) {
      return;
    }

    for (const message of messages.exhausted(instant, policy.maxReceiveCount)) {
      messages.remove(message);
      target.add(
        message.onDeadLetterQueue({
          instant,
          sourceQueueArn,
          toFifoQueue: target.name.isFifo,
        }),
        instant,
      );
    }
  }

  /**
   * When each message a move at an instant would take became movable.
   *
   * That is when its last visibility timeout lapsed, or when the policy and
   * the dead-letter queue were both there to move it, whichever came later.
   */
  instants(request: SimSqsDeadLetterMove): readonly Date[] {
    const { policy, messages, policySince, instant } = request;

    if (policy === undefined) {
      return [];
    }

    const target = this.find(policy);

    if (target === undefined) {
      return [];
    }

    const since = Math.max(policySince.getTime(), target.createdAt.getTime());

    return messages
      .exhausted(instant, policy.maxReceiveCount)
      .map(({ availableFrom }) => Math.max(availableFrom.getTime(), since))
      .map((movable) => new Date(Math.min(movable, instant.getTime())));
  }

  /**
   * The dead-letter queue a policy names, or undefined once it has been deleted.
   */
  private find(policy: SimSqsRedrivePolicy): SimSqsQueue | undefined {
    return this.queues.findByArn(policy.deadLetterTargetArn);
  }
}
