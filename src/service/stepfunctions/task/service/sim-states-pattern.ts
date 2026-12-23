/**
 * What a `Resource` ends with to wait for a task token.
 */
export const simStatesTokenPattern = ".waitForTaskToken";

/**
 * Split what a `Resource` calls from the pattern the task waits under.
 *
 * The pattern is written after the operation, as `.sync`, `.sync:2` and
 * `.waitForTaskToken` are. A `Resource` with none answers with an empty one.
 */
export function splitSimStatesPattern(written: string): {
  readonly call: string;
  readonly pattern: string;
} {
  const at = written.indexOf(".");

  return at === -1
    ? { call: written, pattern: "" }
    : { call: written.slice(0, at), pattern: written.slice(at) };
}
