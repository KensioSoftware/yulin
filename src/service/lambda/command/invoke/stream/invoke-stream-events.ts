import { SimLambdaStreamedResponse } from "../../../function/stream/sim-lambda-response-stream.js";
import { functionErrorDocument, resultPayload } from "../invoke-payload.js";
import type {
  SimInvokeWithResponseStreamComplete,
  SimInvokeWithResponseStreamEvent,
} from "./invoke-with-response-stream.command.js";

/** What an invocation left to answer with, once it has settled. */
export interface SimLambdaStreamEnding {
  /** The result of a handler that streams nothing, as one chunk. */
  readonly chunks: readonly Uint8Array[];
  readonly failure?: {
    readonly ErrorCode: string;
    readonly ErrorDetails: string;
  };
}

/**
 * Wait for an invocation to settle, and read what it ended with.
 */
export async function simLambdaStreamEnding(
  invocation: Promise<unknown>,
  settled: () => Promise<void>,
): Promise<SimLambdaStreamEnding> {
  try {
    const result = await invocation;

    // A streamed response has been followed chunk by chunk already.
    return {
      chunks:
        result instanceof SimLambdaStreamedResponse
          ? []
          : [resultPayload(result)],
    };
  } catch (error) {
    return {
      chunks: [],
      failure: {
        ErrorCode: "Unhandled",
        ErrorDetails: JSON.stringify(functionErrorDocument(error)),
      },
    };
  } finally {
    await settled();
  }
}

/**
 * The events of a streamed response. Each chunk is one, and `InvokeComplete` is
 * the last.
 */
export async function* simLambdaStreamEvents(
  chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  completed: () => Promise<SimInvokeWithResponseStreamComplete>,
): AsyncGenerator<SimInvokeWithResponseStreamEvent> {
  for await (const chunk of chunks) {
    yield { PayloadChunk: { Payload: new Uint8Array(chunk) } };
  }

  yield { InvokeComplete: await completed() };
}
