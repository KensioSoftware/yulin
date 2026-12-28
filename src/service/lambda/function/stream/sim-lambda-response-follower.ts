import type { SimLambdaResponseStream } from "./sim-lambda-response-stream.js";

/**
 * Follows a response stream from its first chunk to the end of the invocation
 * writing it.
 *
 * Chunks are held until they are read. One written before the handler failed
 * is still read, and the failure is reported after it.
 */
export class SimLambdaResponseFollower {
  /** The stream followed, for the content type it is sent as. */
  readonly stream: SimLambdaResponseStream;

  /** Each chunk as it is written, until the invocation has settled. */
  readonly chunks: AsyncIterable<Uint8Array>;

  readonly #held: Buffer[] = [];
  #ended = false;
  #woken = Promise.withResolvers<undefined>();

  readonly #hold = (chunk: Buffer): void => {
    this.#held.push(chunk);
    this.#woken.resolve(undefined);
  };

  constructor(stream: SimLambdaResponseStream) {
    this.stream = stream;
    this.chunks = this.#follow();
    stream.on("chunk", this.#hold);
  }

  /**
   * Report that the invocation has settled. A handler that has timed out may
   * go on writing, and none of that is followed.
   */
  end(): void {
    this.stream.off("chunk", this.#hold);
    this.#ended = true;
    this.#woken.resolve(undefined);
  }

  /**
   * Wait until something has been written, or the invocation has settled.
   */
  async started(): Promise<void> {
    await this.#woken.promise;
  }

  async *#follow(): AsyncGenerator<Uint8Array> {
    while (!this.#ended || this.#held.length > 0) {
      // oxlint-disable-next-line no-await-in-loop -- each wait is for the next chunk
      await this.#woken.promise;
      // Replaced before the held chunks are read, so a chunk written while
      // they are being read wakes the next wait.
      this.#woken = Promise.withResolvers();
      yield* this.#held.splice(0);
    }
  }
}
