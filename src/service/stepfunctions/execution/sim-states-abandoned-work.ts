/**
 * What a run has under way that has to be told if the run is given up on.
 *
 * A branch, an iteration and a task waiting for its answer all outlive the
 * call that started them.
 */
export class SimStatesAbandonedWork {
  readonly #listeners = new Set<() => void>();

  /**
   * Say what to do if the run is given up on, and get back the way to forget
   * it once the work is over.
   */
  add(listener: () => void): () => void {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Give up on all of it, in the order it was started.
   */
  abandon(): void {
    this.#listeners.forEach((listener) => {
      listener();
    });
  }
}
