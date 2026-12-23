import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimStatesTaskLimits } from "../../retry/sim-states-task-timeouts.js";
import { SimStatesJobStops } from "./sim-states-job-stops.js";
import type { SimStatesTaskAnswer } from "./sim-states-task-answer.js";
import { SimStatesTaskTimers } from "./sim-states-task-timers.js";

interface SimStatesTaskHoldProperties {
  readonly stateName: string;
  readonly background: BackgroundScheduler;
  readonly limits: SimStatesTaskLimits;
}

/**
 * One attempt at a `Task` state, held open until something answers it.
 *
 * The first answer is the one that counts. A token sent after the timeout, or
 * a handler still running when the timeout fires, finds the attempt closed.
 */
export class SimStatesTaskHold {
  readonly background: BackgroundScheduler;

  /**
   * What the attempt runs against. It begins when these are started.
   */
  readonly timers: SimStatesTaskTimers;

  /**
   * How to stop the job the attempt is waiting for, should it be abandoned.
   */
  readonly jobs: SimStatesJobStops;

  readonly #closing = Promise.withResolvers<undefined>();
  #isOpen = true;
  #answer: SimStatesTaskAnswer | undefined;
  #listener: ((answer: SimStatesTaskAnswer) => Promise<void>) | undefined;

  constructor(properties: SimStatesTaskHoldProperties) {
    this.background = properties.background;
    this.jobs = new SimStatesJobStops(properties.background);
    this.timers = new SimStatesTaskTimers({
      ...properties,
      expire: async (failure): Promise<void> => {
        await this.settle(failure);
      },
    });
  }

  /**
   * Whether the attempt is still waiting for an answer.
   */
  get isOpen(): boolean {
    return this.#isOpen;
  }

  /**
   * Settles once the attempt has closed, answered or abandoned.
   */
  get closed(): Promise<undefined> {
    return this.#closing.promise;
  }

  /**
   * How the attempt ended, where it has.
   */
  get answer(): SimStatesTaskAnswer | undefined {
    return this.#answer;
  }

  /**
   * End the attempt, and carry the execution on from it.
   *
   * An attempt that has already closed takes no second answer.
   */
  async settle(answer: SimStatesTaskAnswer): Promise<void> {
    if (!this.#isOpen) {
      return;
    }

    this.#answer = answer;
    this.#close();

    await this.#listener?.(answer);
  }

  /**
   * Say what carries the execution on from an attempt it stopped waiting for.
   */
  onAnswer(listener: (answer: SimStatesTaskAnswer) => Promise<void>): void {
    this.#listener = listener;
  }

  /**
   * Give up on the attempt, because the run it belongs to was given up on.
   */
  abandon(): void {
    if (!this.#isOpen) {
      return;
    }

    this.#close();
    this.jobs.abandon();
  }

  #close(): void {
    this.#isOpen = false;
    this.timers.stop();
    this.#closing.resolve(undefined);
  }
}
