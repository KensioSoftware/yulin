import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimEventBridge } from "../../sim-event-bridge.js";

/**
 * Delete a bus that did not finish creating, where the caller may.
 *
 * What stopped the bus is the failure worth reporting, and a refusal here says
 * nothing about it.
 */
async function removeUnfinishedBus(
  eventBridge: SimEventBridge,
  Name: string,
  options: SimCfnResourceCallerOptions | undefined,
): Promise<void> {
  try {
    await eventBridge.deleteEventBus({ input: { Name } }, options);
  } catch {
    // The caller may not delete the bus, and it stays.
  }
}

/**
 * Put a new bus's own `Policy` on it, taking the bus away again where that
 * fails.
 *
 * The Resource never finished creating, and nothing else would delete it.
 */
export async function putSimCfnEventBusOwnPolicy(
  eventBridge: SimEventBridge,
  { name, policy }: { readonly name: string; readonly policy: string },
  options: SimCfnResourceCallerOptions | undefined,
): Promise<void> {
  try {
    await eventBridge.putPermission(
      { input: { EventBusName: name, Policy: policy } },
      options,
    );
  } catch (error) {
    await removeUnfinishedBus(eventBridge, name, options);

    throw error;
  }
}
