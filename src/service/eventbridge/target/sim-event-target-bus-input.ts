import { SimEventBridgeUnsimulatedInputException } from "../error/sim-event-bridge.error.js";
import type { SimEventTargetInputProperties } from "./input/sim-event-target-input.js";
import type { SimEventTargetArn } from "./sim-event-target-arn.js";

/**
 * Refuse an input on a target that is an event bus.
 *
 * AWS takes none for a bus in another Account, and does not document what a
 * bus in the same Account makes of one.
 */
export function refuseBusInput(
  arn: SimEventTargetArn,
  target: SimEventTargetInputProperties,
): void {
  if (arn.service !== "events") {
    return;
  }

  const { Input: input, InputPath: path, InputTransformer } = target;

  if ([input, path, InputTransformer].some((value) => value !== undefined)) {
    throw new SimEventBridgeUnsimulatedInputException(
      `Input, InputPath and InputTransformer are not simulated for the ` +
        `event bus target ${arn.value}. A bus receives the event it was sent.`,
    );
  }
}
