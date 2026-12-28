import { AsyncLocalStorage } from "node:async_hooks";

import type { SimLambdaResponseStream } from "../stream/sim-lambda-response-stream.js";

/**
 * What a synchronous Invoke request asks of the invocation it starts, beyond
 * the event.
 */
export interface SimLambdaInvokeRequest {
  /** The name of the function the request invokes. */
  readonly functionName: string;

  /** The `ClientContext` the request carried, decoded. */
  readonly clientContext?: unknown;

  /**
   * Where the invocation's log output is collected, for a request asking for
   * `LogType: "Tail"`.
   */
  readonly tail?: string[] | undefined;

  /**
   * Follow the response stream of a streaming handler as it is written, for a
   * Function URL in `RESPONSE_STREAM` mode.
   */
  readonly onResponseStream?:
    | ((stream: SimLambdaResponseStream) => void)
    | undefined;
}

const storage = new AsyncLocalStorage<SimLambdaInvokeRequest>();

/**
 * The Invoke request an invocation is running for, tracked with Node.js
 * asynchronous context tracking.
 *
 * The request reaches the handler's context and the function's log writer
 * this way, without passing through every layer between the Invoke command and
 * the invocation. Both read it by function name. A handler that invokes
 * another function inherits the outer request's context, and the other
 * function's name keeps the outer request from reaching it.
 */
export const simLambdaInvokeRequestContext = {
  /**
   * Run an invocation for a request.
   */
  async run<T>(
    request: SimLambdaInvokeRequest,
    invocation: () => Promise<T>,
  ): Promise<T> {
    return await storage.run(request, invocation);
  },

  /**
   * Start work outside any request, as an asynchronous invocation starts, so
   * it never answers the request that happened to start it.
   */
  exit<T>(work: () => T): T {
    return storage.exit(work);
  },

  /**
   * The request the current invocation of a function is running for, if one
   * asked for anything.
   */
  of(functionName: string): SimLambdaInvokeRequest | undefined {
    const request = storage.getStore();

    return request?.functionName === functionName ? request : undefined;
  },

  /** Add to the log tail the current request asked for, if it asked. */
  tee(functionName: string, text: string): void {
    simLambdaInvokeRequestContext.of(functionName)?.tail?.push(text);
  },
};
