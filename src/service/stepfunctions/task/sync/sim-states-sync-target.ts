import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  type SimStatesTaskRequest,
  SimStatesTaskTarget,
} from "../sim-states-task-target.js";
import type { SimStatesJob } from "./sim-states-job.js";

/**
 * A `Task` state that starts a job and waits for it to finish.
 */
export class SimStatesSyncTarget extends SimStatesTaskTarget {
  override readonly waitsFor = "job";
  readonly #start: SimStatesTaskTarget;
  readonly #job: SimStatesJob;

  constructor(start: SimStatesTaskTarget, job: SimStatesJob) {
    super();
    this.#start = start;
    this.#job = job;
  }

  override async run(request: SimStatesTaskRequest): Promise<JSONValue> {
    const started = await this.#start.run(request);

    await this.#job.follow(started, request);

    return started;
  }

  override handlerFailure(error: unknown, stateName: string): Error {
    return this.#start.handlerFailure(error, stateName);
  }
}
