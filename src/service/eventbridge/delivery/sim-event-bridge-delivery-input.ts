import { SimEventBridgeTargetInputInvalid } from "../error/sim-event-bridge-delivery.error.js";
import type { SimEventBridgeDeliveryRequest } from "./sim-event-bridge-delivery.js";

/**
 * What a target receives, as the text a queue or a topic carries.
 */
export function simEventBridgeDeliveryText(
  request: SimEventBridgeDeliveryRequest,
): string {
  return request.target.input({
    envelope: request.event.toEnvelope(),
    ruleArn: request.ruleArn,
    ruleName: request.ruleName,
    receivedAt: request.receivedAt,
  });
}

/**
 * What a target receives, as text known to be JSON.
 *
 * Only an `InputTransformer` can build text that is not JSON, and a target
 * that takes JSON does not receive it.
 */
export function simEventBridgeDeliveryJson(
  request: SimEventBridgeDeliveryRequest,
): string {
  const text = simEventBridgeDeliveryText(request);

  try {
    JSON.parse(text);
  } catch {
    throw new SimEventBridgeTargetInputInvalid(
      `The input of target ${request.target.id} on rule ` +
        `${request.ruleName} is not JSON, and ${request.target.arn.value} ` +
        `takes JSON. It is ${text}`,
    );
  }

  return text;
}

/**
 * What a target receives, as the value a Lambda handler is handed.
 */
export function simEventBridgeDeliveryDocument(
  request: SimEventBridgeDeliveryRequest,
): unknown {
  return JSON.parse(simEventBridgeDeliveryJson(request));
}
