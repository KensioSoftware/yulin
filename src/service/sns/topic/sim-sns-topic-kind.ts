import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";
import {
  simSnsBooleanTopicAttribute,
  simSnsFifoTopicAttributeName,
} from "./sim-sns-fifo-topic-attributes.js";
import {
  type SimSnsTopicAttributeInput,
  SimSnsTopicAttributes,
} from "./sim-sns-topic-attributes.js";
import type { SimSnsTopicName } from "./sim-sns-topic-name.js";

/**
 * Read the attributes a new topic starts with, as a FIFO topic or a standard
 * one.
 *
 * The name and the `FifoTopic` attribute both say which kind a topic is, and
 * real SNS refuses a request where they disagree. `FifoTopic` set to `false`
 * is a standard topic, the same as leaving it out.
 */
export function simSnsNewTopicAttributes(
  name: SimSnsTopicName,
  requested: SimSnsTopicAttributeInput,
): SimSnsTopicAttributes {
  const { [simSnsFifoTopicAttributeName]: fifoTopic, ...settable } = requested;
  const fifo =
    fifoTopic !== undefined &&
    simSnsBooleanTopicAttribute(simSnsFifoTopicAttributeName, fifoTopic);

  if (fifo && !name.isFifo) {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: Topic Name '${name.value}' is invalid. Fifo Topic ` +
        `names must end with .fifo and must be made up of only uppercase and ` +
        `lowercase ASCII letters, numbers, underscores, and hyphens, and ` +
        `must be between 1 and 256 characters long.`,
    );
  }

  if (!fifo && name.isFifo) {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: Topic Name '${name.value}' is invalid. A name ` +
        `ending in .fifo needs the FifoTopic attribute set to true.`,
    );
  }

  const defaults = fifo
    ? SimSnsTopicAttributes.fifoDefaults()
    : SimSnsTopicAttributes.defaults();

  return defaults.with(settable);
}
