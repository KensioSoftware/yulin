import { simAwsLineage } from "../../../aws/lineage/sim-aws-lineage.js";
import { SimSqsUnsupportedOperation } from "../../error/sim-sqs.error.js";
import type { SimSqsMessage } from "../../message/sim-sqs-message.js";
import { SimSqsMessageAttributes } from "../../message/sim-sqs-message-attributes.js";
import type { SimSqsMessageWrite } from "../../message/sim-sqs-message-writer.js";
import type { SimSqsSentMessage } from "./send.command.js";

/**
 * Read the message a send request describes.
 *
 * Whether the queue takes a message group, a deduplication id or a delay is
 * the queue's to decide, so the writer checks those against the queue.
 */
export function sentMessageWrite(
  sent: SimSqsSentMessage,
  senderId?: string,
): SimSqsMessageWrite {
  return {
    senderId,
    attributeBytes: sentAttributeBytes(sent),
    body: sent.MessageBody,
    attributes: SimSqsMessageAttributes.of(sent.MessageAttributes),
    delaySeconds: sent.DelaySeconds,
    traceHeader: sentTraceHeader(sent) ?? simAwsLineage.traceHeader(),
    messageGroupId: sent.MessageGroupId,
    deduplicationId: sent.MessageDeduplicationId,
  };
}

/**
 * The size of the message a send request describes, as SQS counts it.
 */
export function sentMessageBytes(sent: SimSqsSentMessage): number {
  return Buffer.byteLength(sent.MessageBody ?? "") + sentAttributeBytes(sent);
}

/**
 * The bytes a message's attributes add to its size, which is the name, the
 * data type and the value of each. An attribute left undefined is not sent.
 */
function sentAttributeBytes(sent: SimSqsSentMessage): number {
  return Object.entries(sent.MessageAttributes ?? {}).reduce(
    (total, [name, attribute]) =>
      attribute === undefined
        ? total
        : total +
          Buffer.byteLength(name) +
          Buffer.byteLength(attribute.DataType ?? "") +
          Buffer.byteLength(attribute.StringValue ?? "") +
          (attribute.BinaryValue?.byteLength ?? 0),
    0,
  );
}

/**
 * The digest of a message's attributes, which SQS reports only when there are
 * some.
 */
export function sentMessageAttributesDigest(
  message: SimSqsMessage,
): string | undefined {
  if (message.attributes.isEmpty) {
    return undefined;
  }

  return message.attributes.digest();
}

/**
 * The X-Ray trace header a send request carries, which is the one message
 * system attribute real SQS accepts on a send.
 *
 * A message sent with none from inside a Lambda invocation gets the one the
 * invocation's SDK would add, carrying the chain of requests it is part of.
 */
function sentTraceHeader(sent: SimSqsSentMessage): string | undefined {
  const attributes = sent.MessageSystemAttributes;

  if (attributes === undefined) {
    return undefined;
  }

  const names = Object.keys(attributes);
  const header = attributes["AWSTraceHeader"];

  if (header === undefined || names.some((name) => name !== "AWSTraceHeader")) {
    throw new SimSqsUnsupportedOperation(
      "AWSTraceHeader is the only message system attribute a message can be " +
        "sent with",
    );
  }

  return header.StringValue;
}
