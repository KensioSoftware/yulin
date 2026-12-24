import { SimEventBridgeTargetNotFound } from "../error/sim-event-bridge-delivery.error.js";
import { simEventLogMessage } from "../target/sim-event-target-log-input.js";
import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";
import {
  simEventBridgeDeliveryDocument,
  simEventBridgeDeliveryText,
} from "./sim-event-bridge-delivery-input.js";

/**
 * Write the event to the log group a target names, on a stream of its own.
 *
 * Simulated CloudWatch Logs holds no resource policies, and a log group admits
 * every rule here.
 */
export function deliverToLogGroup(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope } = delivery;
  const { arn, declared } = request.target;
  const logGroupName = arn.resourceName;

  if (scope.logs().findLogGroup(logGroupName) === undefined) {
    return Promise.reject(
      new SimEventBridgeTargetNotFound(
        `${arn.value} is not a simulated CloudWatch Logs log group.`,
      ),
    );
  }

  const message =
    declared.InputTransformer === undefined
      ? simEventBridgeDeliveryText(request)
      : simEventLogMessage(simEventBridgeDeliveryDocument(request));

  scope.logs().serviceWriter().write(logGroupName, request.event.id, [message]);

  return Promise.resolve();
}
