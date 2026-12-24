import { SimStatesInvalidDefinition } from "../error/sim-step-functions.error.js";
import type { SimStateMachineType } from "../machine/sim-state-machine.js";
import type { SimStatesDefinition } from "./sim-states-definition.js";
import type { SimStatesState } from "./sim-states-state.js";

/**
 * Check that a state machine of this type can run its definition.
 *
 * An `EXPRESS` state machine cannot wait for a job or for a task token, and
 * real Step Functions refuses to create one that does.
 */
export function checkSimStatesTypeRuns(
  definition: SimStatesDefinition,
  type: SimStateMachineType,
): void {
  if (type !== "EXPRESS") {
    return;
  }

  for (const [name, state] of definition.States) {
    if (state.Type === "Task" && state.target.waitsFor !== "response") {
      throw new SimStatesInvalidDefinition(
        `The Task state ${name} has a Resource of ${state.Resource}. An ` +
          "EXPRESS state machine does not support .sync or .waitForTaskToken.",
      );
    }

    for (const inner of innerDefinitions(state)) {
      checkSimStatesTypeRuns(inner, type);
    }
  }
}

/**
 * The definitions written inside a state that runs states of its own.
 */
function innerDefinitions(
  state: SimStatesState,
): readonly SimStatesDefinition[] {
  if (state.Type === "Parallel") {
    return state.Branches;
  }

  return state.Type === "Map" ? [state.ItemProcessor] : [];
}
