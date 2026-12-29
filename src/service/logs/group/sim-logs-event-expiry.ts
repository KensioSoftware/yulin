import type { SimClock } from "../../../util/clock/sim-clock.js";

export const simLogsMillisecondsPerDay = 24 * 60 * 60 * 1000;

/**
 * When the events of one log group expire.
 *
 * An event is as old as the timestamp it was written with, and it expires once
 * it is older than the group's retention. The age is measured on simulated
 * time. Real CloudWatch Logs takes up to 72 hours to delete an event after
 * that. An event here goes as soon as it expires.
 */
export class SimLogsEventExpiry {
  readonly #clock: SimClock;
  #retentionInDays: number | undefined;

  constructor(clock: SimClock) {
    this.#clock = clock;
  }

  /**
   * How many days an event is kept, or undefined for one kept forever.
   */
  get retentionInDays(): number | undefined {
    return this.#retentionInDays;
  }

  /**
   * Set how many days an event is kept.
   */
  setRetention(retentionInDays: number | undefined): void {
    this.#retentionInDays = retentionInDays;
  }

  /**
   * The timestamp of the oldest event still kept.
   */
  oldestKept(): number {
    return this.#retentionInDays === undefined
      ? -Infinity
      : this.#clock.now().getTime() -
          this.#retentionInDays * simLogsMillisecondsPerDay;
  }
}
