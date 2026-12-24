import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesFailState } from "../definition/sim-states-state.js";
import { readSimStatesFailPath } from "./sim-states-fail-path.js";
import type {
  SimStatesStateContext,
  SimStatesStateOutcome,
} from "./sim-states-state-outcome.js";

/**
 * The default a `Fail` state reports when it names no error.
 */
const unnamedFailError = "States.Unknown";

/**
 * A `Fail` state, which ends the execution with the error it names.
 *
 * `ErrorPath` and `CausePath` read the two strings out of the state's input or
 * the context object.
 */
export function runSimStatesFail(
  state: SimStatesFailState,
  input: JSONValue,
  context: SimStatesStateContext,
): SimStatesStateOutcome {
  const read = (field: "ErrorPath" | "CausePath"): string | undefined =>
    // The field is one of the two named above.
    // oxlint-disable-next-line security/detect-object-injection
    readSimStatesFailPath(field, state[field], input, context);

  return {
    kind: "fail",
    error: state.Error ?? read("ErrorPath") ?? unnamedFailError,
    cause: state.Cause ?? read("CausePath"),
  };
}
