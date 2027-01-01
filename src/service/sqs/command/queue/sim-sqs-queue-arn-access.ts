import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { SimSqsResourceNotFoundException } from "../../error/sim-sqs-limit.error.js";
import { SimSqsMissingParameter } from "../../error/sim-sqs.error.js";
import type { SimSqsQueueStore } from "../../queue/sim-sqs-queue-store.js";
import type { SimSqsAuthorizer } from "../authorize/sim-sqs-authorizer.js";
import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import type { SimSqsReachedQueue } from "./sim-sqs-queue-access.js";

interface SimSqsQueueArnAccessProperties {
  readonly queues: SimSqsQueueStore;
  readonly authorizer: SimSqsAuthorizer;
  readonly clock: BackgroundScheduler;
}

/**
 * How a request reaches a queue it names by ARN, which only the message move
 * operations do.
 */
export class SimSqsQueueArnAccess {
  private readonly queues: SimSqsQueueStore;
  private readonly authorizer: SimSqsAuthorizer;
  private readonly clock: BackgroundScheduler;

  constructor(properties: SimSqsQueueArnAccessProperties) {
    this.queues = properties.queues;
    this.authorizer = properties.authorizer;
    this.clock = properties.clock;
  }

  /**
   * Resolve the queue a request names by ARN in one of its parameters,
   * authorizing every action it takes first.
   */
  reach(
    actions: readonly [string, ...string[]],
    parameter: { readonly name: string; readonly arn: string | undefined },
    options?: SimSqsRequestOptions,
  ): SimSqsReachedQueue {
    const { name, arn } = parameter;

    if (arn === undefined || arn === "") {
      throw new SimSqsMissingParameter(
        `The request must contain the parameter ${name}.`,
      );
    }

    const now = this.clock.now();

    this.queues.applyLifecycle(now);

    const queue = this.queues.findByArn(arn);

    queue?.history.accessed(now);

    const [caller] = actions.map((action) =>
      this.authorizer.authorizeQueue({
        action,
        queueArn: arn,
        queue,
        options,
      }),
    );

    if (queue === undefined || caller === undefined) {
      throw new SimSqsResourceNotFoundException(
        `The resource that you specified for the ${name} parameter doesn't ` +
          `exist.`,
      );
    }

    return { queue, caller };
  }
}
