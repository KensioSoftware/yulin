import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimEventBusLocation } from "../bus/sim-event-bus-arn.js";
import { SimEventBusName } from "../bus/sim-event-bus-name.js";
import type { SimEventBridgeBusAccess } from "../command/bus/sim-event-bridge-bus-access.js";
import type { SimEventBridgeRequestOptions } from "../command/sim-event-bridge-request-options.js";
import type { SimEventBridgeEvent } from "../event/sim-event-bridge-event.js";
import type { SimEventBridgeRouter } from "./sim-event-bridge-router.js";

/**
 * Where an event goes once its sender is known to be allowed to send it.
 */
export type SimEventBridgeBusEntrance = (event: SimEventBridgeEvent) => void;

/**
 * Reaches the simulated EventBridge of another Account or Region.
 */
export type SimEventBridgeElsewhere = (
  location: SimEventBusLocation,
) => SimEventBridgeInboundEvents;

/**
 * Who is sending from outside the scope, and what the request tells IAM.
 *
 * The caller is always stated. An omitted one would be read as the root of the
 * Account being sent to.
 */
interface SimEventBridgeInboundOptions extends SimEventBridgeRequestOptions {
  readonly caller: SimAwsCaller;
}

interface SimEventBridgeInboundEventsProperties {
  readonly access: SimEventBridgeBusAccess;
  readonly router: SimEventBridgeRouter;
}

/**
 * Takes events onto this scope's buses from outside the scope.
 *
 * A PutEvents naming a bus ARN in another Account and a rule whose target is a
 * bus both arrive here. This scope authorizes them, with the bus's own policy
 * as part of the decision.
 */
export class SimEventBridgeInboundEvents {
  private readonly access: SimEventBridgeBusAccess;
  private readonly router: SimEventBridgeRouter;

  constructor(properties: SimEventBridgeInboundEventsProperties) {
    this.access = properties.access;
    this.router = properties.router;
  }

  /**
   * Whether this scope has a bus of the given name.
   */
  hasBus(name: string): boolean {
    return this.access.buses.find(name) !== undefined;
  }

  /**
   * Admit a caller to a bus, answering with the way onto it.
   */
  admit(
    name: string,
    options: SimEventBridgeInboundOptions,
  ): SimEventBridgeBusEntrance {
    this.access.authorizeName(
      "events:PutEvents",
      SimEventBusName.of(name),
      options,
    );

    return (event) => {
      this.router.deliver(name, event);
    };
  }
}
