import type { JSONValue } from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimStatesTaskAnswer } from "../hold/sim-states-task-answer.js";
import type { SimStatesTaskRequest } from "../sim-states-task-target.js";

/**
 * A kind of job a `.sync` integration starts and waits for.
 */
export interface SimStatesJob {
  /**
   * Follow the job a call started, and answer the task's attempt when it ends.
   *
   * `started` is what the call that started it answered.
   */
  follow(started: JSONValue, request: SimStatesTaskRequest): Promise<void>;
}

/**
 * The failure a job that ended badly gives its task.
 *
 * The cause is the job itself as JSON, which is how a `Catch` finds out what
 * went wrong with it.
 */
export function simStatesJobFailure(job: JSONValue): SimStatesTaskAnswer {
  return {
    kind: "failed",
    error: "States.TaskFailed",
    cause: JSON.stringify(job),
  };
}

/**
 * Read a name or an ARN out of what the call that started a job answered.
 */
export function simStatesJobMember(
  started: JSONValue | undefined,
  member: string,
): string {
  // The member is one a job names in its own code.
  // oxlint-disable-next-line security/detect-object-injection
  const held = isRecord(started) ? started[member] : undefined;

  return typeof held === "string" ? held : "";
}
