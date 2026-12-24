import { SimSnsMessageAttributes } from "../message/sim-sns-message-attributes.js";
import type { SimSnsPublishedMessage } from "../message/sim-sns-published-message.js";

/**
 * The attributes an endpoint is sent with a message.
 *
 * Real SNS sends none for a message with a `json` structure. The message keeps
 * its own, which filter policies and SMS settings are read from.
 */
export function simSnsDeliveredAttributes(
  message: SimSnsPublishedMessage,
): SimSnsMessageAttributes {
  return message.structure === undefined
    ? message.attributes
    : SimSnsMessageAttributes.none;
}
