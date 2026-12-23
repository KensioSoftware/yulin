import type { JSONValue } from "../../../util/type-guard/json.js";
import { readSimStatesExpression } from "../data/sim-states-expression.js";
import type { SimStatesFailState } from "../definition/sim-states-state.js";
import { SimStatesRuntimeFailure } from "../error/sim-step-functions.error.js";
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
    readPath(field, state[field], input, context);

  return {
    kind: "fail",
    error: state.Error ?? read("ErrorPath") ?? unnamedFailError,
    cause: state.Cause ?? read("CausePath"),
  };
}

/**
 * Read the string one of the two paths selects.
 */
function readPath(
  field: string,
  path: string | undefined,
  input: JSONValue,
  context: SimStatesStateContext,
): string | undefined {
  if (path === undefined) {
    return undefined;
  }

  const value = readSimStatesExpression(
    field,
    path,
    input,
    context.contextObject,
  );

  if (typeof value !== "string") {
    throw new SimStatesRuntimeFailure(
      `The Fail state ${context.stateName} has a ${field} of ${path}, which ` +
        "selects something that is not a string.",
    );
  }

  return value;
}
