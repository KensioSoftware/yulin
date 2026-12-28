import { SimSdkStreamAlreadyConsumedError } from "../error/sim-sdk.error.js";

/**
 * A simulated SDK event stream: the async iterable an operation modelled on
 * `application/vnd.amazon.eventstream` answers with.
 *
 * The SDK hands one of these to calling code as `ConverseStream`'s `stream`
 * and `InvokeModelWithResponseStream`'s `body`.
 */
export type SimSdkEventStream<TEvent> = AsyncIterable<TEvent>;

/**
 * Build a simulated SDK event stream over the events it yields.
 *
 * An array of events is available as soon as the stream is made. Real AWS sends
 * them as the model generates them, and a simulation with no model has nothing
 * to wait for. What the stream keeps is the order and the one-shot reading,
 * which is what code accumulating a response depends on. An operation that does
 * have something to wait for gives an async iterable, read as it is asked for.
 *
 * The stream is consumable once, matching `simSdkStreamBody`. Iterating a
 * second time raises rather than replaying, because a real event stream is a
 * socket that has already been read to the end.
 */
export function simSdkEventStream<TEvent>(
  events: readonly TEvent[] | AsyncIterable<TEvent>,
): SimSdkEventStream<TEvent> {
  let consumed = false;

  return {
    [Symbol.asyncIterator](): AsyncIterator<TEvent> {
      if (consumed) {
        throw new SimSdkStreamAlreadyConsumedError(
          "Simulated SDK event stream was already consumed and cannot be " +
            "read again",
        );
      }

      consumed = true;

      return iterate(events);
    },
  };
}

async function* iterate<TEvent>(
  events: Iterable<TEvent> | AsyncIterable<TEvent>,
): AsyncGenerator<TEvent> {
  yield* events;
}
