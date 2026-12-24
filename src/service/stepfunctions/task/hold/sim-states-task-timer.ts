import type { BackgroundScheduler } from "../../../../util/background/background.js";

const millisecondsInASecond = 1000;

interface SimStatesTaskTimerProperties {
  readonly background: BackgroundScheduler;

  /**
   * How long the timer runs for. One given nothing never fires.
   */
  readonly seconds: number | undefined;
  readonly expire: () => Promise<void>;
}

/**
 * One of the timers an attempt at a task runs against, on the simulation's
 * clock.
 */
export class SimStatesTaskTimer {
  readonly #properties: SimStatesTaskTimerProperties;

  constructor(properties: SimStatesTaskTimerProperties) {
    this.#properties = properties;
  }

  /**
   * Run the timer from now, whether or not it was already running.
   */
  start(): void {
    const { background, seconds, expire } = this.#properties;

    if (seconds === undefined) {
      return;
    }

    this.stop();
    background.scheduleAt(
      new Date(background.now().getTime() + seconds * millisecondsInASecond),
      expire,
    );
  }

  /**
   * Take the timer off the clock.
   */
  stop(): void {
    this.#properties.background.cancelScheduled(this.#properties.expire);
  }
}
