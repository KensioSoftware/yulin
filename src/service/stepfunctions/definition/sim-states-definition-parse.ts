import type { JSONValue } from "../../../util/type-guard/json.js";
import { isRecord } from "../../../util/type-guard/record.js";
import { SimStatesInvalidDefinition } from "../error/sim-step-functions.error.js";
import { checkSimStatesQueryLanguage } from "./sim-states-query-language.js";
import type { SimStatesDefinition } from "./sim-states-definition.js";
import type { SimStatesState } from "./sim-states-state.js";
import { isSimStatesTimeout } from "../retry/sim-states-task-timeouts.js";
import { parseSimStatesState } from "./sim-states-state-parse.js";
import { checkSimStatesTransitions } from "./sim-states-transitions.js";

/**
 * Read a state machine definition from the JSON string it was written as.
 *
 * A definition using anything this simulator does not run is refused whole,
 * naming the state and what it used. A state machine missing one state runs
 * wrong, and running wrong gives a passing test that lies.
 */
export function parseSimStatesDefinition(
  definition: string,
): SimStatesDefinition {
  const document = readDocument(definition);
  const timeout = readTimeout(document["TimeoutSeconds"]);

  return {
    ...parseSimStatesDefinitionDocument(document),
    ...(timeout !== undefined && { TimeoutSeconds: timeout }),
  };
}

/**
 * Read how long a whole execution may run for.
 */
function readTimeout(written: JSONValue | undefined): number | undefined {
  if (written === undefined || isSimStatesTimeout(written)) {
    return written;
  }

  throw new SimStatesInvalidDefinition(
    `The state machine has a TimeoutSeconds of ${JSON.stringify(written)}. ` +
      "It is a whole number of seconds, 1 or more.",
  );
}

/**
 * Read a definition from the JSON object it was written as.
 *
 * A `Parallel` state's branch is a definition of its own, written inside the
 * one holding it, so a branch is read through here as well.
 */
export function parseSimStatesDefinitionDocument(
  document: Record<string, JSONValue>,
): SimStatesDefinition {
  checkSimStatesQueryLanguage(
    "The state machine definition",
    document["QueryLanguage"],
  );

  const states = readStates(document);
  const startAt = document["StartAt"];

  if (typeof startAt !== "string") {
    throw new SimStatesInvalidDefinition(
      "A state machine definition needs a StartAt naming the state it begins at.",
    );
  }

  if (!states.has(startAt)) {
    throw new SimStatesInvalidDefinition(
      `StartAt names ${startAt}, which is not one of this state machine's states.`,
    );
  }

  checkSimStatesTransitions(states);

  const comment = document["Comment"];

  return {
    ...(typeof comment === "string" && { Comment: comment }),
    StartAt: startAt,
    States: states,
  };
}

/**
 * Read the definition string as the JSON object it has to be.
 */
function readDocument(definition: string): Record<string, JSONValue> {
  let document: JSONValue;

  try {
    document = JSON.parse(definition) as JSONValue;
  } catch {
    throw new SimStatesInvalidDefinition(
      "The state machine definition is not JSON.",
    );
  }

  if (!isRecord(document)) {
    throw new SimStatesInvalidDefinition(
      "A state machine definition is a JSON object.",
    );
  }

  return document;
}

/**
 * Read every state, refusing the ones this simulator has no implementation
 * for.
 */
function readStates(
  document: Record<string, JSONValue>,
): ReadonlyMap<string, SimStatesState> {
  const declared = document["States"];

  if (!isRecord(declared) || Object.keys(declared).length === 0) {
    throw new SimStatesInvalidDefinition(
      "A state machine definition needs a States object holding at least one state.",
    );
  }

  const states = new Map<string, SimStatesState>();

  for (const [name, state] of Object.entries(declared)) {
    states.set(name, parseSimStatesState(name, state));
  }

  return states;
}
