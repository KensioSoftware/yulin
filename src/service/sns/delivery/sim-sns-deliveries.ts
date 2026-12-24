import {
  SimSnsDeliveryNotPermitted,
  SimSnsEndpointNotFound,
} from "../error/sim-sns-delivery.error.js";
import { simSnsSqsProtocol } from "../subscription/sim-sns-subscription-protocol.js";
import {
  type SimSnsDeliveryFailure,
  SimSnsDeliveryFailures,
} from "./sim-sns-delivery-failures.js";
import type { SimSnsDeliveryRequest } from "./sim-sns-delivery.js";
import type { SimSnsProtocolDeliveryEndpoints } from "./sim-sns-protocol-delivery-endpoints.js";

/**
 * Whether SNS itself failed to deliver, which is what a dead-letter queue is
 * for.
 *
 * Real SNS invokes a function asynchronously, and has delivered the message
 * once Lambda accepts it. A handler that throws is Lambda's to retry.
 */
function isUndelivered(
  request: SimSnsDeliveryRequest,
  error: unknown,
): boolean {
  return (
    request.subscription.protocol === simSnsSqsProtocol ||
    error instanceof SimSnsDeliveryNotPermitted ||
    error instanceof SimSnsEndpointNotFound
  );
}

/**
 * Makes one delivery at a time, keeping whatever went wrong.
 *
 * A failure is recorded, because a background task left rejected would fail an
 * unrelated `backgroundTasksComplete()`, and real SNS never reports a delivery
 * failure to the caller who published.
 */
export class SimSnsDeliveries {
  private readonly failures = new SimSnsDeliveryFailures();

  private readonly endpoints: SimSnsProtocolDeliveryEndpoints;

  constructor(endpoints: SimSnsProtocolDeliveryEndpoints) {
    this.endpoints = endpoints;
  }

  /**
   * Every message this scope could not deliver.
   */
  get failed(): readonly SimSnsDeliveryFailure[] {
    return this.failures.all;
  }

  /**
   * Deliver one message, sending it to the subscription's dead-letter queue if
   * the endpoint does not take it.
   */
  async deliver(request: SimSnsDeliveryRequest): Promise<void> {
    const { subscription } = request;

    try {
      await this.endpoints.deliver(request);
    } catch (error) {
      this.record(request, subscription.endpoint.value, error);

      const target = subscription.attributes.redrivePolicy?.target;

      if (target !== undefined && isUndelivered(request, error)) {
        await this.deadLetter(request, target.value);
      }
    }
  }

  private async deadLetter(
    request: SimSnsDeliveryRequest,
    queueArn: string,
  ): Promise<void> {
    try {
      await this.endpoints.deliverToQueue({ ...request, queueArn });
    } catch (error) {
      this.record(request, queueArn, error);
    }
  }

  private record(
    { subscription, message }: SimSnsDeliveryRequest,
    endpointArn: string,
    error: unknown,
  ): void {
    this.failures.record({
      topicArn: subscription.topicArn,
      subscriptionArn: subscription.arn.value,
      endpointArn,
      messageId: message.messageId,
      error,
    });
  }
}
