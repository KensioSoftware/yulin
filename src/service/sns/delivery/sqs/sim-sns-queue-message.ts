import type { SimSendMessageCommand } from "../../../sqs/command/message/send.command.js";
import { isSimSnsFifoName } from "../../topic/sim-sns-topic-name.js";
import { simSnsDeliveredAttributes } from "../sim-sns-delivered-attributes.js";
import type { SimSnsDeliveryRequest } from "../sim-sns-delivery.js";
import { SimSnsEnvelope } from "../sim-sns-envelope.js";

/**
 * What one queue is sent for a published message.
 *
 * Which form the body takes is the subscription's business rather than the
 * queue's. `RawMessageDelivery` is an SQS and HTTP protocol setting on real
 * SNS, so it is asked here rather than anywhere a Lambda delivery would see it:
 * a function subscribed with it on is invoked with the whole event all the
 * same.
 *
 * Raw delivery takes the envelope away, so the message attributes have nowhere
 * to travel but the SQS message itself. A consumer written for raw delivery
 * reads them there, and one taking the envelope reads them out of it.
 */
export class SimSnsQueueMessage {
  private readonly request: SimSnsDeliveryRequest;

  constructor(request: SimSnsDeliveryRequest) {
    this.request = request;
  }

  /**
   * The SendMessage input this delivery becomes.
   */
  sendMessageInput(queueUrl: string): SimSendMessageCommand["input"] {
    const { subscription, message, notification } = this.request;

    const ordering = this.orderingFor(queueUrl);

    if (subscription.attributes.rawMessageDelivery) {
      return {
        QueueUrl: queueUrl,
        MessageBody: message.body.value,
        MessageAttributes: simSnsDeliveredAttributes(message).asSqsAttributes(),
        ...ordering,
      };
    }

    return {
      QueueUrl: queueUrl,
      MessageBody: new SimSnsEnvelope({ notification }).body,
      ...ordering,
    };
  }

  /**
   * What the queue is told about the message's order.
   *
   * A FIFO queue takes the group and the deduplication id the topic had. A
   * standard queue takes the group of a message from a standard topic, for
   * fair queueing. A FIFO topic passes it neither.
   */
  private orderingFor(
    queueUrl: string,
  ): Pick<
    SimSendMessageCommand["input"],
    "MessageGroupId" | "MessageDeduplicationId"
  > {
    const { messageGroupId, deduplicationId } = this.request.message.ordering;

    if (isSimSnsFifoName(queueUrl)) {
      return {
        MessageGroupId: messageGroupId,
        MessageDeduplicationId: deduplicationId,
      };
    }

    return deduplicationId === undefined
      ? { MessageGroupId: messageGroupId }
      : {};
  }
}
