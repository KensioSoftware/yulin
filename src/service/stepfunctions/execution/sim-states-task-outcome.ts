import type { JSONValue } from "../../../util/type-guard/json.js";
import { simStatesEffectiveOutput } from "../data/sim-states-data-flow.js";
import { checkSimStatesDataLimit } from "../data/sim-states-data-limit.js";
import type { SimStatesTaskState } from "../definition/sim-states-state.js";
import type { SimStatesTaskAnswer } from "../task/hold/sim-states-task-answer.js";
import { simStatesFailureFrom } from "./sim-states-failure.js";
import type {
  SimStatesSettledOutcome,
  SimStatesStateContext,
} from "./sim-states-state-outcome.js";

/**
 * What the state does with the answer its attempt ended with.
 */
export function simStatesTaskOutcome(
  state: SimStatesTaskState,
  input: JSONValue,
  answer: SimStatesTaskAnswer,
  { contextObject, stateName }: SimStatesStateContext,
): SimStatesSettledOutcome {
  if (answer.kind === "failed") {
    return { ...answer, kind: "fail" };
  }

  try {
    // The limit is on what the task answered, whatever ResultSelector would
    // have kept of it.
    checkSimStatesDataLimit(stateName, answer.result);

    const output = simStatesEffectiveOutput(
      input,
      answer.result,
      state,
      contextObject,
    );

    return state.Next === undefined
      ? { kind: "succeed", output }
      : { kind: "next", output, next: state.Next };
  } catch (error) {
    // The answer can arrive long after the state was entered, from a caller
    // with no part in how the state shapes its output.
    return simStatesFailureFrom(error);
  }
}
