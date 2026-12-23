import { simEventPartitionKey } from "../target/sim-event-target-parameters.js";
import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryText } from "./sim-event-bridge-delivery-input.js";
import {
  callAsEventBridgeTargetRole,
  simEventBridgeCallerOptions,
} from "./sim-event-bridge-role-call.js";

/**
 * Put the event onto the Kinesis stream a target names.
 */
export async function deliverToStream(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;
  const { arn, declared } = request.target;

  await callAsEventBridgeTargetRole(delivery, () =>
    scope.kinesis().putRecord(
      {
        input: {
          StreamName: arn.resourceName,
          Data: Buffer.from(simEventBridgeDeliveryText(request)),
          PartitionKey: simEventPartitionKey(
            declared,
            request.event.toEnvelope(),
          ),
        },
      },
      simEventBridgeCallerOptions(caller),
    ),
  );
}

/**
 * Put the event onto the Firehose stream a target names.
 */
export async function deliverToDeliveryStream(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;

  await callAsEventBridgeTargetRole(delivery, () =>
    scope.firehose().putRecord(
      {
        input: {
          DeliveryStreamName: request.target.arn.resourceName,
          Record: { Data: Buffer.from(simEventBridgeDeliveryText(request)) },
        },
      },
      simEventBridgeCallerOptions(caller),
    ),
  );
}
