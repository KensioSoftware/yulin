import type { JSONValue } from "../../../util/type-guard/json.js";
import { parseSimStatesReadPath } from "../data/sim-states-context-path.js";
import { isSimStatesIntrinsic } from "../data/sim-states-intrinsic-argument.js";
import { parseSimStatesIntrinsic } from "../data/sim-states-intrinsic-parse.js";
import { SimStatesInvalidDefinition } from "../error/sim-step-functions.error.js";
import { simStatesNestedRefusal } from "./sim-states-nested-refusal.js";

/**
 * Check the error and the cause a `Fail` state names.
 *
 * Each is written as a string or read from a path, and a state writing both is
 * refused as real Step Functions refuses it.
 */
export function checkSimStatesFailFields(
  name: string,
  state: Record<string, JSONValue>,
): void {
  for (const field of ["Error", "Cause"]) {
    const path = `${field}Path`;
    // Both names are built from the two above.
    // oxlint-disable-next-line security/detect-object-injection
    const [literal, read] = [state[field], state[path]];

    if (literal !== undefined && read !== undefined) {
      throw new SimStatesInvalidDefinition(
        `The Fail state ${name} carries both ${field} and ${path}. It takes ` +
          "one of the two.",
      );
    }

    if (literal !== undefined && typeof literal !== "string") {
      throw new SimStatesInvalidDefinition(
        `The Fail state ${name} has a ${field} that is not a string.`,
      );
    }

    if (read !== undefined) {
      checkPath(name, path, read);
    }
  }
}

/**
 * Check that one of the two paths is a Reference Path or an intrinsic.
 */
function checkPath(name: string, field: string, written: JSONValue): void {
  if (typeof written !== "string") {
    throw new SimStatesInvalidDefinition(
      `The Fail state ${name} has a ${field} that is neither a Reference ` +
        "Path nor an intrinsic function.",
    );
  }

  try {
    if (isSimStatesIntrinsic(written)) {
      parseSimStatesIntrinsic(written);
    } else {
      parseSimStatesReadPath(written);
    }
  } catch (error) {
    throw simStatesNestedRefusal(`The Fail state ${name}, ${field}`, error);
  }
}
