import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesExecutionStatus } from "./sim-states-execution-status.js";

/**
 * How an execution ended, and when.
 */
export interface SimStatesExecutionEnd {
  readonly status: Exclude<SimStatesExecutionStatus, "RUNNING">;
  readonly at: Date;
  readonly output?: JSONValue;
  readonly error?: string | undefined;
  readonly cause?: string | undefined;
}

/**
 * The end of one execution, which happens once.
 *
 * A state still running when a caller stopped the execution finishes later,
 * and what it produced changes nothing.
 */
export class SimStatesExecutionEnding {
  readonly #listeners: (() => Promise<void>)[] = [];
  #end: SimStatesExecutionEnd | undefined;

  /**
   * How the execution ended, where it has.
   */
  get end(): SimStatesExecutionEnd | undefined {
    return this.#end;
  }

  /**
   * End the execution, and say whether this is what ended it.
   */
  take(end: SimStatesExecutionEnd): boolean {
    if (this.#end !== undefined) {
      return false;
    }

    this.#end = end;

    return true;
  }

  /**
   * Say what to do once the execution has ended, which is now where it already
   * has.
   */
  async whenEnded(listener: () => Promise<void>): Promise<void> {
    if (this.#end !== undefined) {
      await listener();
      return;
    }

    this.#listeners.push(listener);
  }

  /**
   * Tell whatever is waiting that the execution has ended.
   */
  async tell(): Promise<void> {
    await Promise.all(
      this.#listeners.splice(0).map(async (listener) => {
        await listener();
      }),
    );
  }
}
