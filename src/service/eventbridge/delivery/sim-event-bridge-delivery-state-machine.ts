import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryDocument } from "./sim-event-bridge-delivery-input.js";
import {
  callAsEventBridgeTargetRole,
  simEventBridgeCallerOptions,
} from "./sim-event-bridge-role-call.js";

/**
 * Start an execution of the state machine a target names, with the event as
 * its input.
 */
export async function deliverToStateMachine(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;
  const input = simEventBridgeDeliveryDocument(request);

  await callAsEventBridgeTargetRole(delivery, () =>
    scope.stepFunctions().startExecution(
      {
        input: {
          stateMachineArn: request.target.arn.value,
          input: JSON.stringify(input),
        },
      },
      simEventBridgeCallerOptions(caller),
    ),
  );
}
