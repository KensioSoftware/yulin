/**
 * Splits what a handler writes into lines.
 *
 * A chunk is whatever reached the stream, which need not be a whole line: a
 * handler writing to `process.stdout` directly can send one line in several
 * writes. What is left over after the last newline is held back until the
 * write that completes it, so a line is never split across two log events.
 */
export class SimLambdaOutputLines {
  #pending = "";

  /** The lines a chunk completes. */
  completedBy(chunk: string): string[] {
    const lines = (this.#pending + chunk).split("\n");
    this.#pending = lines.pop() ?? "";

    return lines;
  }

  /** What was written without a closing newline, as a line of its own. */
  remaining(): string[] {
    return this.#pending === "" ? [] : this.completedBy("\n");
  }
}
