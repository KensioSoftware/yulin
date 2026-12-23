import { simAwsCallerFor } from "../../../aws/caller/sim-aws-resolved-caller.js";
import {
  isEventBusInScope,
  parseEventBusArn,
  type SimEventBusLocation,
} from "../../bus/sim-event-bus-arn.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type {
  SimEventBridgeBusEntrance,
  SimEventBridgeElsewhere,
} from "../../routing/sim-event-bridge-inbound-events.js";
import type { SimEventBridgeRouter } from "../../routing/sim-event-bridge-router.js";
import type { SimEventBridgeBusAccess } from "../bus/sim-event-bridge-bus-access.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";

const putEvents = "events:PutEvents";

interface SimEventBridgeEntryBusesProperties {
  readonly access: SimEventBridgeBusAccess;
  readonly router: SimEventBridgeRouter;
  readonly elsewhere?: SimEventBridgeElsewhere | undefined;
}

/**
 * Finds the bus a PutEvents entry names, in this scope or another.
 */
export class SimEventBridgeEntryBuses {
  private readonly access: SimEventBridgeBusAccess;
  private readonly router: SimEventBridgeRouter;
  private readonly elsewhere: SimEventBridgeElsewhere | undefined;

  constructor(properties: SimEventBridgeEntryBusesProperties) {
    this.access = properties.access;
    this.router = properties.router;
    this.elsewhere = properties.elsewhere;
  }

  /**
   * Authorize the caller for the bus an entry names, answering with the way
   * onto it.
   */
  admit(
    requested: string | undefined,
    options: SimEventBridgeRequestOptions | undefined,
  ): SimEventBridgeBusEntrance {
    const location = parseEventBusArn(requested ?? "");

    if (
      location !== undefined &&
      this.elsewhere !== undefined &&
      !isEventBusInScope(location, this.access.accountRegionScope)
    ) {
      return this.admitElsewhere(this.elsewhere, location, requested, options);
    }

    const busName = this.access.requestedName(requested);

    // PutEvents takes no `/` in a bus name or ARN, so it cannot name a partner
    // event bus. Only the partner that owns the bus's event source sends
    // events to it.
    if (busName.isPartner) {
      throw new SimEventBridgeValidationException(
        `Invalid parameter: EventBusName Reason: '${busName.value}' is a ` +
          `partner event bus, and only its partner sends events to it.`,
      );
    }

    this.access.authorizeName(putEvents, busName, options);

    return (event) => {
      this.router.deliver(busName.value, event);
    };
  }

  /**
   * Admit the caller to a bus in another Account or Region.
   *
   * The caller is resolved here, where an omitted one is this Account's root,
   * and the bus's own Account decides.
   */
  private admitElsewhere(
    elsewhere: SimEventBridgeElsewhere,
    location: SimEventBusLocation,
    requested: string | undefined,
    options: SimEventBridgeRequestOptions | undefined,
  ): SimEventBridgeBusEntrance {
    const caller = this.access.authorizer.callerOf(
      putEvents,
      String(requested),
      options,
    );

    return elsewhere(location).admit(location.name, simAwsCallerFor(caller));
  }
}
