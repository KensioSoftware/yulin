import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  type SimStatesTaskRequest,
  SimStatesTaskTarget,
} from "../sim-states-task-target.js";

/**
 * A `Task` state that hands out a token and waits for it to come back.
 *
 * The call it makes is the one the `Resource` names without the pattern. The
 * response to that call is thrown away, and the task's result is what
 * `SendTaskSuccess` carries.
 */
export class SimStatesTokenTarget extends SimStatesTaskTarget {
  override readonly waitsFor = "token";
  readonly #call: SimStatesTaskTarget;

  constructor(call: SimStatesTaskTarget) {
    super();
    this.#call = call;
  }

  override async run(request: SimStatesTaskRequest): Promise<JSONValue> {
    return await this.#call.run(request);
  }

  override handlerFailure(error: unknown, stateName: string): Error {
    return this.#call.handlerFailure(error, stateName);
  }
}
