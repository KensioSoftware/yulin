import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<string>();

/**
 * The invocation a line of output belongs to, tracked with Node.js
 * asynchronous context tracking.
 *
 * One log writer records every invocation of a function, and invocations can
 * overlap. A structured log line names the request it came from.
 */
export const simLambdaLoggedRequest = {
  /** Run an invocation, or part of one, under its request id. */
  run<T>(requestId: string, work: () => T): T {
    return storage.run(requestId, work);
  },

  /** The id of the request the current code is running for. */
  id(): string | undefined {
    return storage.getStore();
  },
};
