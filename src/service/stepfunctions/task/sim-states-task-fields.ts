import type { JSONValue } from "../../../util/type-guard/json.js";
import { SimStatesUnsimulatedInput } from "../error/sim-step-functions.error.js";
import { checkSimStatesTaskTimeouts } from "../retry/sim-states-task-timeout-check.js";

/**
 * The fields of a `Task` state this simulator has no implementation for.
 */
export const simStatesTaskFieldsUnsimulated = ["Credentials"] as const;

/**
 * Check the fields of a `Task` state that are not about what it invokes.
 *
 * `Credentials` names another role for the task to run as. A task ignoring it
 * would be authorized as the wrong role, and the field is refused.
 */
export function checkSimStatesTaskFields(
  stateName: string,
  state: Record<string, JSONValue>,
): void {
  const present = simStatesTaskFieldsUnsimulated.filter((field) =>
    Object.hasOwn(state, field),
  );

  if (present.length > 0) {
    throw new SimStatesUnsimulatedInput(
      `The Task state ${stateName} carries ${present.join(", ")}, which this ` +
        "simulator does not run yet.",
    );
  }

  checkSimStatesTaskTimeouts(stateName, state);
}
