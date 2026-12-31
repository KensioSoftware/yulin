import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimSesEventTarget } from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";
import { SimSesCloudWatchEventDelivery } from "./sim-ses-cloudwatch-event-delivery.js";
import { SimSesEventBridgeEventDelivery } from "./sim-ses-event-bridge-event-delivery.js";
import type { SimSesEventDeliveries } from "./sim-ses-event-deliveries.js";
import { SimSesFirehoseEventDelivery } from "./sim-ses-firehose-event-delivery.js";
import { SimSesSnsEventDelivery } from "./sim-ses-sns-event-delivery.js";

interface SimAwsSesEventDeliveriesProperties {
  readonly simAws: SimAws;

  /** The Account and Region the messages are sent from. */
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Publishes sending events into the rest of the simulation.
 *
 * The other service is looked up when an event is delivered, because building
 * one scope's services from inside another's would have no end.
 */
export class SimAwsSesEventDeliveries implements SimSesEventDeliveries {
  readonly #sns: SimSesSnsEventDelivery;
  readonly #eventBridge: SimSesEventBridgeEventDelivery;
  readonly #firehose: SimSesFirehoseEventDelivery;
  readonly #cloudWatch: SimSesCloudWatchEventDelivery;

  constructor(properties: SimAwsSesEventDeliveriesProperties) {
    this.#sns = new SimSesSnsEventDelivery(properties);
    this.#eventBridge = new SimSesEventBridgeEventDelivery(properties);
    this.#firehose = new SimSesFirehoseEventDelivery(properties);
    this.#cloudWatch = new SimSesCloudWatchEventDelivery(properties);
  }

  async deliver(
    target: SimSesEventTarget,
    event: SimSesSendingEvent,
  ): Promise<void> {
    switch (target.kind) {
      case "sns": {
        await this.#sns.deliver(target, event);
        return;
      }
      case "eventBridge": {
        await this.#eventBridge.deliver(event);
        return;
      }
      case "firehose": {
        await this.#firehose.deliver(target, event);
        return;
      }
      case "cloudWatch": {
        this.#cloudWatch.deliver(target, event);
      }
    }
  }
}
