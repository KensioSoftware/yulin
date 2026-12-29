import {
  hostClearTimeout as clearTimeout,
  hostSetImmediate as setImmediate,
  hostSetTimeout as setTimeout,
} from "../timer/host-timers.js";

/**
 * Where scheduled tasks wait for the host to come round to them.
 *
 * Every task leaves the call stack that scheduled it, and tasks take their
 * turns in the order they asked for them.
 *
 * A turn normally comes from a zero millisecond `setTimeout`, which Node.js
 * holds for about a millisecond. A test can step through the states a resource
 * passes through by waiting on the same timer, so that pace is kept while
 * nobody is waiting for the simulation to settle.
 *
 * Settling only asks for the work to be over. While anything is settling,
 * turns come from `setImmediate`, and a chain of tasks takes no timer for each
 * step.
 */
export class BackgroundTurns {
  readonly #waiting = new Map<() => void, NodeJS.Timeout>();
  #settling = 0;

  /**
   * Wait for the next turn.
   */
  async next(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (this.#settling > 0) {
        setImmediate(resolve);
        return;
      }

      const timer = setTimeout(() => {
        this.#waiting.delete(resolve);
        resolve();
      }, 0);

      this.#waiting.set(resolve, timer);
    });
  }

  /**
   * Give out turns without the timer until a wait for the simulation is over.
   *
   * Tasks already waiting on the timer are moved across first, ahead of
   * anything scheduled from here on.
   */
  async whileSettling(settle: () => Promise<void>): Promise<void> {
    this.#settling += 1;
    this.#releaseWaiting();

    try {
      await settle();
    } finally {
      this.#settling -= 1;
    }
  }

  #releaseWaiting(): void {
    for (const [resolve, timer] of this.#waiting) {
      clearTimeout(timer);
      setImmediate(resolve);
    }

    this.#waiting.clear();
  }
}
