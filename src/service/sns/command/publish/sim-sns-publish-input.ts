import {
  SimSnsInvalidParameterException,
  SimSnsUnsimulatedInputException,
} from "../../error/sim-sns.error.js";
import { SimSnsMessageAttributes } from "../../message/sim-sns-message-attributes.js";
import { simSnsCheckedOrdering } from "../../message/sim-sns-message-ordering.js";
import { SimSnsMessageStructure } from "../../message/sim-sns-message-structure.js";
import type { SimSnsPublishedMessageInput } from "../../message/sim-sns-published-message.js";
import type { SimSnsFifoTopicAttributes } from "../../topic/sim-sns-fifo-topic-attributes.js";
import type {
  SimPublishCommandInput,
  SimSnsPublishedFields,
} from "./publish.command.js";

/**
 * Refuse a publish to somewhere other than a topic or a phone number.
 *
 * Real SNS publishes to a topic, to a phone number, or to a mobile application
 * endpoint. The endpoint is the one that is not simulated, so it is refused
 * rather than answered with a message id for a message that reached nothing.
 */
export function refuseUnsimulatedPublishTarget(
  input: SimPublishCommandInput,
): void {
  if (input.TargetArn !== undefined) {
    throw new SimSnsUnsimulatedInputException(
      "TargetArn publishes to a mobile application endpoint, which simulated " +
        "SNS does not support. Publish to a TopicArn or a PhoneNumber instead.",
    );
  }

  if (input.TopicArn !== undefined && input.PhoneNumber !== undefined) {
    throw new SimSnsInvalidParameterException(
      "Invalid parameter: A publish names a TopicArn or a PhoneNumber, and " +
        "this one names both",
    );
  }
}

/**
 * Read the message a publish describes.
 *
 * `fifo` is what the topic says about order, and is absent for a standard
 * topic and for a publish to a phone number.
 */
export function simSnsPublishedMessageInput(
  published: SimSnsPublishedFields,
  fifo?: SimSnsFifoTopicAttributes,
): SimSnsPublishedMessageInput {
  return {
    message: published.Message,
    subject: published.Subject,
    attributes: SimSnsMessageAttributes.of(published.MessageAttributes),
    structure: SimSnsMessageStructure.of(
      published.MessageStructure,
      published.Message,
    ),
    ordering: simSnsCheckedOrdering(
      fifo,
      {
        messageGroupId: published.MessageGroupId,
        deduplicationId: published.MessageDeduplicationId,
      },
      published.Message,
    ),
  };
}
