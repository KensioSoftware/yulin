import { simEventMessageGroupId } from "../target/sim-event-target-parameters.js";
import {
  type SimEventBridgeAssumedDelivery,
  simEventBridgeDeliverySource,
} from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryText } from "./sim-event-bridge-delivery-input.js";
import { sendEventBridgeQueueMessage } from "./sim-event-bridge-queue-message.js";
import { callAsEventBridgeTargetRole } from "./sim-event-bridge-role-call.js";

/**
 * Put the event on the queue a target names, if the queue admits EventBridge
 * for this rule or the target's role may send to it.
 *
 * The message body is the event, as JSON. Real EventBridge puts the event
 * itself on the queue rather than wrapping it in an envelope of its own, which
 * is what makes a queue target simpler to consume than an SNS subscription.
 */
export async function deliverToQueue(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;
  const { arn, declared } = request.target;

  await callAsEventBridgeTargetRole(delivery, () =>
    sendEventBridgeQueueMessage(scope, {
      queueName: arn.resource,
      queueArn: arn.value,
      body: simEventBridgeDeliveryText(request),
      groupId: simEventMessageGroupId(declared, request.event.toEnvelope()),
      source: simEventBridgeDeliverySource(request),
      caller,
    }),
  );
}
