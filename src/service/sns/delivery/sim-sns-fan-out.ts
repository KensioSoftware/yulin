import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimSnsPublishedMessage } from "../message/sim-sns-published-message.js";
import type { SimSnsSubscriptionStore } from "../subscription/sim-sns-subscription-store.js";
import type { SimSnsTopic } from "../topic/sim-sns-topic.js";
import { SimSnsDeliveries } from "./sim-sns-deliveries.js";
import { SimSnsDeliveryOrder } from "./sim-sns-delivery-order.js";
import type { SimSnsDeliveryRequests } from "./sim-sns-delivery-request.js";
import type { SimSnsDeliveryFailure } from "./sim-sns-delivery-failures.js";
import type { SimSnsProtocolDeliveryEndpoints } from "./sim-sns-protocol-delivery-endpoints.js";

interface SimSnsFanOutProperties {
  readonly subscriptions: SimSnsSubscriptionStore;
  readonly endpoints: SimSnsProtocolDeliveryEndpoints;
  readonly requests: SimSnsDeliveryRequests;
  readonly background: BackgroundScheduler;
}

/**
 * Hands a published message to every subscription of its topic.
 *
 * Delivery happens on the background scheduler, as real SNS delivers after the
 * publish has been answered: a publish gets a message id whether or not
 * anything downstream takes the message.
 * `simAws.backgroundTasksComplete()` is what waits for it.
 */
export class SimSnsFanOut {
  private readonly subscriptions: SimSnsSubscriptionStore;
  private readonly requests: SimSnsDeliveryRequests;
  private readonly background: BackgroundScheduler;
  private readonly deliveries: SimSnsDeliveries;
  private readonly order = new SimSnsDeliveryOrder();

  constructor(properties: SimSnsFanOutProperties) {
    this.subscriptions = properties.subscriptions;
    this.deliveries = new SimSnsDeliveries(properties.endpoints);
    this.requests = properties.requests;
    this.background = properties.background;
  }

  /**
   * Every message this scope could not deliver.
   */
  get deliveryFailures(): readonly SimSnsDeliveryFailure[] {
    return this.deliveries.failed;
  }

  /**
   * Schedule one message for every subscription of a topic that wants it.
   *
   * Each subscription gets its own copy, which is what a topic is for: two
   * queues subscribed to one topic both receive what was published once. A
   * subscription whose filter policy does not match the message is left out,
   * and asking each one separately is what keeps one subscriber's policy from
   * having anything to do with what another receives.
   *
   * A FIFO topic delivers to each subscription in the order it was published
   * to.
   */
  publish(topic: SimSnsTopic, message: SimSnsPublishedMessage): void {
    for (const subscription of this.subscriptions.forTopic(topic.name.value)) {
      const received = message.forProtocol(subscription.protocol);

      if (!subscription.accepts(received)) {
        continue;
      }

      const deliver = async (): Promise<void> => {
        await this.deliveries.deliver(
          this.requests.for(subscription, received),
        );
      };

      this.background.schedule(
        topic.name.isFifo
          ? this.order.next(subscription.arn.value, deliver)
          : deliver,
      );
    }
  }
}
