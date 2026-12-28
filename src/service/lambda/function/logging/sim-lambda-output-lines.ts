import { simLambdaLoggedRequest } from "./json/sim-lambda-logged-request.js";

/**
 * Splits what a handler writes into lines.
 *
 * A chunk is whatever reached the stream, which need not be a whole line: a
 * handler writing to `process.stdout` directly can send one line in several
 * writes. What is left over after the last newline is held back until the
 * write that completes it, so a line is never split across two log events.
 *
 * What is held back belongs to the invocation that wrote it. Invocations of one
 * function can overlap, and none of them completes another's line.
 */
export class SimLambdaOutputLines {
  readonly #pending = new Map<string | undefined, string>();

  /** The lines a chunk completes. */
  completedBy(chunk: string): string[] {
    const requestId = simLambdaLoggedRequest.id();
    const held = this.#pending.get(requestId) ?? "";
    const lines = `${held}${chunk}`.split("\n");
    const pending = lines.pop() ?? "";

    if (pending === "") {
      this.#pending.delete(requestId);
    } else {
      this.#pending.set(requestId, pending);
    }

    return lines;
  }

  /** What was written without a closing newline, as a line of its own. */
  remaining(): string[] {
    return this.#pending.has(simLambdaLoggedRequest.id())
      ? this.completedBy("\n")
      : [];
  }
}
