import type { JSONValue } from "../../../util/type-guard/json.js";
import { SimStatesPathMatchFailure } from "../error/sim-step-functions.error.js";
import { selectSimStatesReadPath } from "./sim-states-context-path.js";
import { evaluateSimStatesIntrinsic } from "./sim-states-intrinsic.js";
import { isSimStatesIntrinsic } from "./sim-states-intrinsic-argument.js";

/**
 * Read the value a Reference Path selects, or an intrinsic function answers.
 *
 * Amazon States Language takes either in a Payload Template field and in the
 * two paths of a `Fail` state.
 */
export function readSimStatesExpression(
  field: string,
  expression: string,
  document: JSONValue,
  context: JSONValue,
): JSONValue {
  if (isSimStatesIntrinsic(expression)) {
    return evaluateSimStatesIntrinsic(expression, document, context);
  }

  const selected = selectSimStatesReadPath(expression, document, context);

  if (selected === undefined) {
    throw new SimStatesPathMatchFailure(
      `${field} reads ${expression}, which selects nothing in the value the ` +
        "state was given.",
    );
  }

  return selected;
}
