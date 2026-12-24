import type { SimEventBusName } from "../../bus/sim-event-bus-name.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";

/**
 * Refuse an entry for a partner event bus.
 *
 * PutEvents takes no `/` in a bus name or ARN, so it cannot name one. Only the
 * partner that owns the bus's event source sends events to it.
 */
export function refusePartnerBus(busName: SimEventBusName): void {
  if (busName.isPartner) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: EventBusName Reason: '${busName.value}' is a ` +
        `partner event bus, and only its partner sends events to it.`,
    );
  }
}
