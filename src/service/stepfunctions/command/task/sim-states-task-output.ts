import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  SimStatesInvalidOutput,
  SimStatesValidationError,
} from "../../error/sim-states-task-token.error.js";

const maximumOutputBytes = 262_144;

/**
 * Read the result a `SendTaskSuccess` carries.
 */
export function readSimStatesTaskOutput(output: string | undefined): JSONValue {
  if (output === undefined) {
    throw new SimStatesValidationError("SendTaskSuccess needs an output.");
  }

  if (Buffer.byteLength(output) > maximumOutputBytes) {
    throw new SimStatesValidationError(
      `The output is over the ${String(maximumOutputBytes)} bytes ` +
        "SendTaskSuccess takes.",
    );
  }

  try {
    return JSON.parse(output) as JSONValue;
  } catch {
    throw new SimStatesInvalidOutput(
      "The output is not JSON. SendTaskSuccess takes it as a JSON string.",
    );
  }
}
