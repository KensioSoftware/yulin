import { simAwsCallerFor } from "../../../aws/caller/sim-aws-resolved-caller.js";
import {
  isEventBusInScope,
  parseEventBusArn,
  type SimEventBusLocation,
} from "../../bus/sim-event-bus-arn.js";
import type {
  SimEventBridgeBusEntrance,
  SimEventBridgeElsewhere,
} from "../../routing/sim-event-bridge-inbound-events.js";
import type { SimEventBridgeRouter } from "../../routing/sim-event-bridge-router.js";
import type { SimEventBridgeBusAccess } from "../bus/sim-event-bridge-bus-access.js";
import {
  defaultEventBusName,
  SimEventBusName,
} from "../../bus/sim-event-bus-name.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";
import { refusePartnerBus } from "./sim-event-bridge-partner-bus-refusal.js";

const putEvents = "events:PutEvents";

interface SimEventBridgeEntryBusesProperties {
  readonly access: SimEventBridgeBusAccess;
  readonly router: SimEventBridgeRouter;
  readonly elsewhere?: SimEventBridgeElsewhere | undefined;
}

/**
 * Whether an AWS service is putting an event of its own on the default bus.
 *
 * It does so without being granted anything, and a policy that denies the
 * Account's own principals leaves it alone.
 */
function isServiceOnDefaultBus(
  busName: SimEventBusName,
  options: SimEventBridgeRequestOptions,
): boolean {
  return (
    busName.value === defaultEventBusName && options.caller?.kind === "service"
  );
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
    options: SimEventBridgeRequestOptions,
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

    refusePartnerBus(busName);

    if (!isServiceOnDefaultBus(busName, options)) {
      this.access.authorizeName(putEvents, busName, options);
    }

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
    options: SimEventBridgeRequestOptions,
  ): SimEventBridgeBusEntrance {
    refusePartnerBus(SimEventBusName.of(location.name));

    const caller = this.access.authorizer.callerOf(
      putEvents,
      String(requested),
      options,
    );

    return elsewhere(location).admit(location.name, {
      ...options,
      caller: simAwsCallerFor(caller),
    });
  }
}
