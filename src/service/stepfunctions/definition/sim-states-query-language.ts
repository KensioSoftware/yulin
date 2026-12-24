import type { JSONValue } from "../../../util/type-guard/json.js";
import { isRecord } from "../../../util/type-guard/record.js";
import {
  SimStatesInvalidDefinition,
  SimStatesUnsimulatedInput,
} from "../error/sim-step-functions.error.js";

/**
 * The fields only a state written in JSONata has.
 */
const jsonataFields = ["Arguments", "Output", "Items", "Condition"];

/**
 * Refuse a query language this simulator does not evaluate.
 *
 * The `QueryLanguage` of a state machine and that of a single state are both
 * read here.
 */
export function checkSimStatesQueryLanguage(
  where: string,
  written: JSONValue | undefined,
): void {
  if (written === undefined || written === "JSONPath") {
    return;
  }

  if (written === "JSONata") {
    throw new SimStatesUnsimulatedInput(
      `${where} has a QueryLanguage of JSONata, which this simulator does ` +
        "not evaluate. It evaluates JSONPath.",
    );
  }

  throw new SimStatesInvalidDefinition(
    `${where} has a QueryLanguage of ${JSON.stringify(written)}. It is ` +
      "JSONPath or JSONata.",
  );
}

/**
 * Refuse what a state writes for a query language or for variables.
 *
 * Reading past one of these would run the state without the data it asked
 * for.
 */
export function checkSimStatesQueryFields(
  name: string,
  state: Record<string, JSONValue>,
): void {
  checkSimStatesQueryLanguage(`The state ${name}`, state["QueryLanguage"]);

  const jsonata = jsonataFields.filter((field) => Object.hasOwn(state, field));

  if (jsonata.length > 0) {
    throw new SimStatesInvalidDefinition(
      `The state ${name} carries ${jsonata.join(", ")}. Only a state whose ` +
        "QueryLanguage is JSONata has that.",
    );
  }

  if (assigns(state)) {
    throw new SimStatesUnsimulatedInput(
      `The state ${name} carries Assign. This simulator has no workflow ` +
        "variables.",
    );
  }
}

/**
 * Whether a state, one of its catchers or one of its Choice rules assigns a
 * variable.
 */
function assigns(state: Record<string, JSONValue>): boolean {
  return [state, state["Catch"], state["Choices"]]
    .flat()
    .some((written) => isRecord(written) && Object.hasOwn(written, "Assign"));
}
