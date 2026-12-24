import { SimStatesAbandonedWork } from "./sim-states-abandoned-work.js";
import type { SimStatesAttempt } from "./sim-states-attempt.js";
import type { SimStatesChildRun } from "./sim-states-child-run.js";
import type { SimStatesChild } from "./sim-states-child.js";

/**
 * What one execution has done so far, and what it still has under way.
 */
export abstract class SimStatesExecutionJournal {
  protected readonly underWay = new SimStatesAbandonedWork();
  readonly #visited: string[] = [];
  readonly #attempts: SimStatesAttempt[] = [];
  readonly #children: SimStatesChild[] = [];

  /**
   * The states this execution has entered, in the order it entered them.
   */
  get visitedStates(): readonly string[] {
    return [...this.#visited];
  }

  /**
   * Every run of a state this execution made, in the order it made them.
   *
   * A state entered once and retried twice is three attempts and one visit.
   */
  get attempts(): readonly SimStatesAttempt[] {
    return [...this.#attempts];
  }

  /**
   * Every branch of every `Parallel` state this execution ran, in the order
   * they were started.
   */
  get children(): readonly SimStatesChild[] {
    return [...this.#children];
  }

  /**
   * Record that the execution has entered a state.
   */
  enter(stateName: string): void {
    this.#visited.push(stateName);
  }

  /**
   * Record that the execution ran a state, and what that run failed with.
   */
  attempt(stateName: string, error: string | undefined): void {
    this.#attempts.push({
      stateName,
      ...(error !== undefined && { error }),
    });
  }

  /**
   * Record a branch this execution ran, however deeply nested the state
   * running it is.
   */
  child(child: SimStatesChildRun): void {
    this.#children.push(child);
    this.whenAbandoned(() => {
      child.abandon();
    });
  }

  whenAbandoned(listener: () => void): () => void {
    return this.underWay.add(listener);
  }
}
