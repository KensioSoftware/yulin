import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";
import { isSimSnsFifoName } from "../topic/sim-sns-topic-name.js";
import {
  simSnsSqsProtocol,
  type SimSnsSubscriptionProtocol,
} from "./sim-sns-subscription-protocol.js";

interface SimSnsSubscribedEndpoint {
  readonly topicArn: string;
  readonly protocol: SimSnsSubscriptionProtocol;
  readonly endpoint: string;
}

/**
 * Refuse an endpoint the topic's type cannot deliver to.
 *
 * A FIFO topic delivers to SQS queues of either type and to nothing else. A
 * standard topic delivers over every protocol, and to standard queues only.
 */
export function assertSimSnsTopicReaches(
  subscribed: SimSnsSubscribedEndpoint,
): void {
  const { topicArn, protocol, endpoint } = subscribed;

  if (isSimSnsFifoName(topicArn)) {
    if (protocol !== simSnsSqsProtocol) {
      throw new SimSnsInvalidParameterException(
        `Invalid parameter: Protocol Reason: a FIFO topic delivers to SQS ` +
          `queues only, and this subscription is over ${protocol}`,
      );
    }

    return;
  }

  if (protocol === simSnsSqsProtocol && isSimSnsFifoName(endpoint)) {
    throw new SimSnsInvalidParameterException(
      "Invalid parameter: Endpoint Reason: FIFO SQS Queues can not be " +
        "subscribed to standard SNS topics",
    );
  }
}
