import type { SimClock } from "../../../util/clock/sim-clock.js";

interface SimWafRateCounterProperties {
  readonly clock: SimClock;
  readonly windowMilliseconds: number;
}

/**
 * What one rate-based rule has counted, by aggregation instance.
 *
 * A count is a window over the simulated clock rather than a running total.
 * The instant of each request is kept, and the instants that have fallen out
 * of the window are dropped as the key is read, so a simulation whose clock
 * has been advanced past the window finds the rule counting from nothing
 * again.
 *
 * The counts belong to the compiled rule, so writing a new set of rules over a
 * web ACL starts them again. Real WAF does the same with a rule it has just
 * been given.
 */
export class SimWafRateCounter {
  readonly #clock: SimClock;
  readonly #windowMilliseconds: number;
  readonly #counted = new Map<string, number[]>();

  constructor(properties: SimWafRateCounterProperties) {
    this.#clock = properties.clock;
    this.#windowMilliseconds = properties.windowMilliseconds;
  }

  /**
   * Count one request against an aggregation key, and answer with what the
   * window holds for that key once it has been counted.
   */
  count(key: string): number {
    const now = this.#clock.now().getTime();
    const within = this.within(key, now);

    within.push(now);
    this.#counted.set(key, within);

    return within.length;
  }

  /**
   * The aggregation keys the window holds more than a limit for.
   */
  keysOver(limit: number): readonly string[] {
    const now = this.#clock.now().getTime();

    return this.#counted
      .keys()
      .filter((key) => this.within(key, now).length > limit)
      .toArray();
  }

  /**
   * The instants counted for a key that are still inside the window.
   */
  private within(key: string, now: number): number[] {
    const since = now - this.#windowMilliseconds;

    return (this.#counted.get(key) ?? []).filter((at) => at > since);
  }
}
