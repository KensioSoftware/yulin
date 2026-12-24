import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";

/**
 * The largest a published message may be, counting its attributes.
 *
 * Real SNS states the limit as 256 KB for a publish and counts the message
 * attributes against it alongside the body, so both are added up here. The
 * exact accounting AWS uses for an attribute is not documented, so this counts
 * the bytes of each attribute's name, data type and value.
 */
export const simSnsMaximumPublishBytes = 262_144;

/**
 * Refuse a publish weighing more than one message is allowed to.
 *
 * A publish of its own is held to the limit here. A batch is held to the same
 * limit over the whole batch rather than over each entry, so it does its own
 * checking and reports its own error.
 */
export function assertSimSnsMessageWithinLimit(byteSize: number): void {
  if (byteSize > simSnsMaximumPublishBytes) {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: Message too long. A message and its attributes may ` +
        `be up to ${String(simSnsMaximumPublishBytes)} bytes, and this one ` +
        `is ${String(byteSize)} bytes.`,
    );
  }
}
