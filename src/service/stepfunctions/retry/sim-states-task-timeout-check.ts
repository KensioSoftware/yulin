import type { JSONValue } from "../../../util/type-guard/json.js";
import { parseSimStatesReadPath } from "../data/sim-states-context-path.js";
import { SimStatesInvalidDefinition } from "../error/sim-step-functions.error.js";
import {
  isSimStatesTimeout,
  simStatesHeartbeatProblem,
  simStatesTimeoutRange,
} from "./sim-states-task-timeouts.js";

const timeoutFields = ["TimeoutSeconds", "HeartbeatSeconds"] as const;

/**
 * Check what a `Task` state's timeout fields hold.
 *
 * Each timeout is written as a number or as a path to one, and a state
 * carrying both spellings of the same one is refused.
 */
export function checkSimStatesTaskTimeouts(
  stateName: string,
  state: Record<string, JSONValue>,
): void {
  for (const field of timeoutFields) {
    const pathField = `${field}Path`;
    // The field is one of the two named above.
    // oxlint-disable-next-line security/detect-object-injection
    const written = state[field];
    // oxlint-disable-next-line security/detect-object-injection
    const path = state[pathField];

    if (written !== undefined && path !== undefined) {
      throw new SimStatesInvalidDefinition(
        `The Task state ${stateName} carries both ${field} and ${pathField}. ` +
          "It takes one of them.",
      );
    }

    if (written !== undefined && !isSimStatesTimeout(written)) {
      throw new SimStatesInvalidDefinition(
        `The Task state ${stateName} has a ${field} of ` +
          `${JSON.stringify(written)}. ${simStatesTimeoutRange}`,
      );
    }

    checkPath(stateName, pathField, path);
  }

  checkHeartbeat(stateName, state);
}

/**
 * Check a heartbeat against a timeout where the definition writes both as
 * numbers. A path is compared when the state runs.
 */
function checkHeartbeat(
  stateName: string,
  state: Record<string, JSONValue>,
): void {
  const { HeartbeatSeconds, TimeoutSeconds } = state;
  const problem = simStatesHeartbeatProblem({
    heartbeatSeconds: writtenSeconds(HeartbeatSeconds),
    timeoutSeconds: writtenSeconds(TimeoutSeconds),
  });

  if (problem !== undefined) {
    throw new SimStatesInvalidDefinition(
      `The Task state ${stateName} cannot run. ${problem}`,
    );
  }
}

function writtenSeconds(written: JSONValue | undefined): number | undefined {
  return isSimStatesTimeout(written) ? written : undefined;
}

/**
 * Check a path field as far as its syntax. What it selects is known when the
 * state runs.
 */
function checkPath(
  stateName: string,
  field: string,
  path: JSONValue | undefined,
): void {
  if (path === undefined) {
    return;
  }

  if (typeof path !== "string") {
    throw new SimStatesInvalidDefinition(
      `The Task state ${stateName} has a ${field} that is not a Reference ` +
        "Path.",
    );
  }

  parseSimStatesReadPath(path);
}
