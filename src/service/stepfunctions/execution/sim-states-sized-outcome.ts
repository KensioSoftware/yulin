import { checkSimStatesDataLimit } from "../data/sim-states-data-limit.js";
import { simStatesFailureFrom } from "./sim-states-failure.js";
import type { SimStatesStateOutcome } from "./sim-states-state-outcome.js";

/**
 * What a state did, held to the size of output Step Functions carries.
 *
 * A state whose output is over the limit fails, and its `Retry` and `Catch`
 * see that failure as they would any other.
 */
export function simStatesSizedOutcome(
  stateName: string,
  outcome: SimStatesStateOutcome,
): SimStatesStateOutcome {
  if (outcome.kind !== "next" && outcome.kind !== "succeed") {
    return outcome;
  }

  try {
    checkSimStatesDataLimit(stateName, outcome.output);
  } catch (error) {
    return simStatesFailureFrom(error);
  }

  return outcome;
}
