import type { BackgroundScheduler } from "../../../../util/background/background.js";

/**
 * How to stop the jobs one attempt at a task is waiting for, should the
 * attempt be abandoned.
 */
export class SimStatesJobStops {
  readonly #background: BackgroundScheduler;
  readonly #stops: (() => Promise<void>)[] = [];
  #isAbandoned = false;

  constructor(background: BackgroundScheduler) {
    this.#background = background;
  }

  /**
   * Say how to stop a job.
   *
   * The attempt can be abandoned while the job is still being asked for, and
   * the job is stopped as soon as it is known.
   */
  add(stop: () => Promise<void>): void {
    if (this.#isAbandoned) {
      this.#run(stop);
      return;
    }

    this.#stops.push(stop);
  }

  /**
   * Stop every job.
   */
  abandon(): void {
    this.#isAbandoned = true;
    this.#stops.forEach((stop) => {
      this.#run(stop);
    });
  }

  /**
   * Stop a job now, and keep the simulation waiting until that is done.
   *
   * Starting straight away stops a job that is due to run as the next
   * background task.
   */
  #run(stop: () => Promise<void>): void {
    const stopping = stop();

    this.#background.schedule(async () => {
      await stopping;
    });
  }
}
