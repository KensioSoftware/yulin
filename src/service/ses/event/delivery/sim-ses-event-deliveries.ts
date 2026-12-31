import type { SimSesEventTarget } from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import { SimSesEventDeliveryError } from "../../error/sim-ses-event-delivery.error.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";

/**
 * How a sending event reaches the service an event destination names.
 */
export interface SimSesEventDeliveries {
  /**
   * Publish one event, throwing where it cannot be.
   */
  deliver(target: SimSesEventTarget, event: SimSesSendingEvent): Promise<void>;
}

/**
 * The deliveries of a simulated SES built on its own, with no simulation around
 * it to publish into.
 */
export class SimSesUnattachedEventDeliveries implements SimSesEventDeliveries {
  // oxlint-disable-next-line require-await -- the interface is asynchronous
  async deliver(target: SimSesEventTarget): Promise<void> {
    throw new SimSesEventDeliveryError(
      `This simulated SES is not part of a SimAws, and has no ${target.kind} ` +
        `to publish to. Reach SES through SimAws to publish events.`,
    );
  }
}
