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
 * step. Settling then waits on the timer once, at the end.
 */
export class BackgroundTurns {
  readonly #waiting = new Map<() => void, NodeJS.Timeout>();
  #settling = 0;
  #untimedTurns = 0;

  /**
   * Wait for the next turn.
   */
  async next(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (this.#settling > 0) {
        this.#takeUntimed(resolve);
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
   * anything scheduled from here on. Settling repeats until it brings no more
   * tasks.
   */
  async whileSettling(settle: () => Promise<void>): Promise<void> {
    this.#settling += 1;

    try {
      let turnsBefore: number;

      do {
        turnsBefore = this.#untimedTurns;
        this.#releaseWaiting();

        // oxlint-disable-next-line no-await-in-loop
        await this.#settleAndCatchUp(settle, turnsBefore);
      } while (this.#untimedTurns !== turnsBefore);
    } finally {
      this.#settling -= 1;
    }
  }

  /**
   * Settle, then let the host's timers catch up.
   *
   * A handler or a test can start something on a zero millisecond timer and
   * hold no promise for it. Those timers fire in the order they were set, and
   * one more set here fires after them. Settling that gave out no turns
   * without the timer has nothing to catch up on.
   */
  async #settleAndCatchUp(
    settle: () => Promise<void>,
    turnsBefore: number,
  ): Promise<void> {
    try {
      await settle();
    } finally {
      if (this.#untimedTurns !== turnsBefore) {
        await zeroMillisecondTimer();
      }
    }
  }

  #releaseWaiting(): void {
    for (const [resolve, timer] of this.#waiting) {
      clearTimeout(timer);
      this.#takeUntimed(resolve);
    }

    this.#waiting.clear();
  }

  #takeUntimed(resolve: () => void): void {
    this.#untimedTurns += 1;
    setImmediate(resolve);
  }
}

async function zeroMillisecondTimer(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}
