import type { SimClock } from "../../../../util/clock/sim-clock.js";

interface CachedAnswer {
  readonly body: string;
  readonly expiresAt: number;
}

interface SimParametersSecretsCacheProperties {
  readonly clock: SimClock;
  readonly size: number;
}

/**
 * What the extension has already read, until each answer's time to live runs
 * out on the simulation's clock.
 *
 * AWS says the extension keeps the values used often and clears the unused
 * ones, without saying how. The answer read longest ago makes way here.
 */
export class SimParametersSecretsCache {
  readonly #clock: SimClock;
  readonly #size: number;
  readonly #answers = new Map<string, CachedAnswer>();

  constructor(properties: SimParametersSecretsCacheProperties) {
    this.#clock = properties.clock;
    this.#size = properties.size;
  }

  /**
   * The answer held for a request, or nothing once it has expired.
   */
  find(key: string): string | undefined {
    const answer = this.#answers.get(key);
    this.#answers.delete(key);

    if (answer === undefined || answer.expiresAt <= this.#now()) {
      return undefined;
    }

    // Put back at the end, which is what orders the map by last use.
    this.#answers.set(key, answer);

    return answer.body;
  }

  /**
   * Hold an answer. A time to live or a cache size of zero holds nothing.
   */
  hold(key: string, body: string, ttlSeconds: number): void {
    if (ttlSeconds === 0 || this.#size === 0) {
      return;
    }

    this.#answers.delete(key);
    const [leastRecent] = this.#answers.keys();
    if (leastRecent !== undefined && this.#answers.size >= this.#size) {
      this.#answers.delete(leastRecent);
    }

    this.#answers.set(key, {
      body,
      expiresAt: this.#now() + ttlSeconds * 1000,
    });
  }

  #now(): number {
    return this.#clock.now().getTime();
  }
}
