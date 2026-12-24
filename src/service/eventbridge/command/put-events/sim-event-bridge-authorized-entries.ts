import type { SimEventBridgeBusEntrance } from "../../routing/sim-event-bridge-inbound-events.js";
import { simEventBridgeEventConditions } from "../authorize/sim-event-bridge-event-conditions.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";
import type { SimPutEventsRequestEntry } from "./put-events.command.js";
import type { SimEventBridgeEntryBuses } from "./sim-event-bridge-entry-buses.js";

/**
 * One entry, and the way onto the bus the caller is allowed to put it on.
 */
export interface SimEventBridgeAuthorizedEntry {
  readonly entry: SimPutEventsRequestEntry;
  readonly deliver: SimEventBridgeBusEntrance;
}

/**
 * Resolve and authorize the bus every entry names, before any of them is
 * delivered.
 *
 * Authorizing entry by entry as each is delivered would leave a refused
 * request half done: an earlier entry's event would already be on its bus when
 * a later entry's refusal threw. Every entry is decided here first, so a
 * request that throws has changed nothing.
 */
export function authorizedEntries(
  entries: readonly SimPutEventsRequestEntry[],
  buses: SimEventBridgeEntryBuses,
  options: SimEventBridgeRequestOptions | undefined,
): readonly SimEventBridgeAuthorizedEntry[] {
  return entries.map((entry) => ({
    entry,
    deliver: buses.admit(entry.EventBusName, {
      ...options,
      requestConditions: {
        ...options?.requestConditions,
        ...simEventBridgeEventConditions({
          source: entry.Source,
          detailType: entry.DetailType,
        }),
      },
    }),
  }));
}
