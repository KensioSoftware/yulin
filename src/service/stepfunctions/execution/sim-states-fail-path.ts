import type { JSONValue } from "../../../util/type-guard/json.js";
import { readSimStatesExpression } from "../data/sim-states-expression.js";
import {
  SimStatesPathMatchFailure,
  SimStatesRuntimeFailure,
} from "../error/sim-step-functions.error.js";
import type { SimStatesStateContext } from "./sim-states-state-outcome.js";

/**
 * Read the string the `ErrorPath` or `CausePath` of a `Fail` state selects.
 */
export function readSimStatesFailPath(
  field: string,
  path: string | undefined,
  input: JSONValue,
  context: SimStatesStateContext,
): string | undefined {
  if (path === undefined) {
    return undefined;
  }

  const value = selected(field, path, input, context);

  if (typeof value !== "string") {
    throw new SimStatesRuntimeFailure(
      `The Fail state ${context.stateName} has a ${field} of ${path}, which ` +
        "does not select a string.",
    );
  }

  return value;
}

/**
 * What the path selects, or nothing where the input has no value there.
 */
function selected(
  field: string,
  path: string,
  input: JSONValue,
  context: SimStatesStateContext,
): JSONValue | undefined {
  try {
    return readSimStatesExpression(field, path, input, context.contextObject);
  } catch (error) {
    if (error instanceof SimStatesPathMatchFailure) {
      return undefined;
    }

    throw error;
  }
}
