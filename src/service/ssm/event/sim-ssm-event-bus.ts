import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimPutEventsCommand } from "../../eventbridge/command/put-events/put-events.command.js";

/**
 * The narrow slice of simulated EventBridge that Parameter Store events need.
 *
 * SimEventBridge structurally implements this interface.
 */
export interface SimSsmEventBus {
  putEvents(
    command: SimPutEventsCommand,
    options?: { readonly caller?: SimAwsCaller },
  ): Promise<unknown>;
}
