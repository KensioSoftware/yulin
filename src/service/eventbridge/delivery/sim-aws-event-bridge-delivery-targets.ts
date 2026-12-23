import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAwsAccountId } from "../../aws/sim-aws-account.js";
import type { AwsRegionName } from "../../aws/sim-aws-region.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type {
  SimEventBridgeAssumedDelivery,
  SimEventBridgeDeadLetterRequest,
  SimEventBridgeDeliveryRequest,
  SimEventBridgeDeliveryTargets,
} from "./sim-event-bridge-delivery.js";
import { SimEventBridgeDeadLetterQueue } from "./sim-event-bridge-dead-letter-queue.js";
import type { SimEventTargetService } from "../target/sim-event-target-resource.js";
import { deliverToBus } from "./sim-event-bridge-delivery-bus.js";
import { deliverToFunction } from "./sim-event-bridge-delivery-function.js";
import { deliverToLogGroup } from "./sim-event-bridge-delivery-log-group.js";
import { deliverToQueue } from "./sim-event-bridge-delivery-queue.js";
import { deliverToStateMachine } from "./sim-event-bridge-delivery-state-machine.js";
import {
  deliverToDeliveryStream,
  deliverToStream,
} from "./sim-event-bridge-delivery-stream.js";
import { deliverToTask } from "./sim-event-bridge-delivery-task.js";
import { deliverToTopic } from "./sim-event-bridge-delivery-topic.js";
import { assumeEventBridgeTargetRole } from "./sim-event-bridge-target-role.js";

/**
 * How each service a rule can target is delivered to.
 */
const destinations: Readonly<
  Record<
    SimEventTargetService,
    (delivery: SimEventBridgeAssumedDelivery) => Promise<void> | void
  >
> = {
  lambda: deliverToFunction,
  sqs: deliverToQueue,
  sns: deliverToTopic,
  ecs: deliverToTask,
  states: deliverToStateMachine,
  kinesis: deliverToStream,
  firehose: deliverToDeliveryStream,
  logs: deliverToLogGroup,
  events: deliverToBus,
};

interface SimAwsEventBridgeDeliveryTargetsProperties {
  readonly simAws: SimAws;
}

/**
 * Everywhere the rules of one simulated AWS instance can send events.
 *
 * The target is looked up when an event is delivered, never when this is
 * built: reaching another service while this one is being constructed is a
 * cycle with no bottom to it.
 *
 * A target in another Account or Region is allowed, since real EventBridge
 * delivers to both, and it is the target's own Account that decides whether
 * the delivery is permitted.
 */
export class SimAwsEventBridgeDeliveryTargets implements SimEventBridgeDeliveryTargets {
  private readonly simAws: SimAws;

  constructor(properties: SimAwsEventBridgeDeliveryTargetsProperties) {
    this.simAws = properties.simAws;
  }

  /**
   * Send one event to the target its ARN names.
   */
  async deliver(request: SimEventBridgeDeliveryRequest): Promise<void> {
    const { arn } = request.target;

    await destinations[arn.service]({
      request,
      scope: this.simAws.accountRegionScope(arn.accountId, arn.regionName),
      caller: await assumeEventBridgeTargetRole(this.simAws, request),
    });
  }

  /**
   * Send an event EventBridge gave up on to the dead-letter queue its target
   * names, in the queue's own Account and Region.
   */
  async deadLetter(request: SimEventBridgeDeadLetterRequest): Promise<void> {
    const config = request.delivery.target.deadLetterConfig;

    assertDefined(config, "A dead letter requires a dead-letter queue");

    const { accountId, regionName, name } = config.queue;
    const scope = this.simAws.accountRegionScope(
      accountId as SimAwsAccountId,
      regionName as AwsRegionName,
    );

    await new SimEventBridgeDeadLetterQueue({ scope }).deliver(request, {
      name,
      arn: config.arn,
    });
  }
}
