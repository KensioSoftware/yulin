import type {
  BackgroundScheduler,
  BackgroundTask,
} from "../../../util/background/background.js";
import type { SimFirehoseRecord } from "./sim-firehose-record.js";

/**
 * The two bounds a buffer is flushed on, in bytes and milliseconds.
 */
export interface SimFirehoseBufferBounds {
  readonly sizeInBytes: number;
  readonly intervalInMilliseconds: number;
}

interface SimFirehoseBufferProperties {
  readonly background: BackgroundScheduler;

  /**
   * The bounds to hold a record to, read as each one arrives. An
   * UpdateDestination can move them.
   */
  readonly bounds: () => SimFirehoseBufferBounds;

  /** What takes the records once the buffer passes a bound. */
  readonly flush: (records: readonly SimFirehoseRecord[]) => Promise<void>;
}

/**
 * Records waiting for one of two bounds.
 *
 * Firehose flushes a buffer once it passes its size or its interval. The size
 * is checked as each record arrives. The interval is a task scheduled on the
 * clock for the instant the buffer is due, which is why advancing simulated
 * time past the interval is what flushes it.
 *
 * The due task is scheduled when a record lands on an empty buffer, so the
 * interval runs from the first record of a buffer rather than from the last.
 * That is the window real Firehose measures.
 */
export class SimFirehoseBuffer {
  readonly #properties: SimFirehoseBufferProperties;
  #records: SimFirehoseRecord[] = [];
  #bytes = 0;
  #due: BackgroundTask | undefined;

  constructor(properties: SimFirehoseBufferProperties) {
    this.#properties = properties;
  }

  /**
   * Take a record, and flush if that fills the buffer or the buffer waits for
   * nothing.
   *
   * That flush happens on the background scheduler rather than inside the put,
   * as real Firehose answers the producer before it writes anything.
   * `simAws.backgroundTasksComplete()` is what waits for it.
   */
  add(record: SimFirehoseRecord): void {
    const { background, bounds } = this.#properties;
    const { sizeInBytes, intervalInMilliseconds } = bounds();

    this.#records.push(record);
    this.#bytes += record.data.byteLength;

    if (intervalInMilliseconds === 0 || this.#bytes >= sizeInBytes) {
      this.#cancelDue();
      background.schedule(async () => {
        await this.#flush();
      });

      return;
    }

    if (this.#records.length > 1) {
      return;
    }

    const task = async (): Promise<void> => {
      await this.#flush();
    };

    this.#due = task;
    background.scheduleAt(
      new Date(background.now().getTime() + intervalInMilliseconds),
      task,
    );
  }

  /**
   * Drop whatever is held, and the flush that was waiting on the clock.
   */
  discard(): void {
    this.#take();
  }

  /**
   * Hand over what is held.
   *
   * Two flushes can be scheduled before either runs, and the second
   * finds a buffer the first has emptied. Real Firehose writes no Object for a
   * buffer nothing arrived in.
   */
  async #flush(): Promise<void> {
    const records = this.#take();

    if (records.length > 0) {
      await this.#properties.flush(records);
    }
  }

  /**
   * Empty the buffer, so a record put while a flush is under way joins the
   * next one.
   */
  #take(): readonly SimFirehoseRecord[] {
    const taken = this.#records;

    this.#cancelDue();
    this.#records = [];
    this.#bytes = 0;

    return taken;
  }

  #cancelDue(): void {
    if (this.#due === undefined) {
      return;
    }

    this.#properties.background.cancelScheduled(this.#due);
    this.#due = undefined;
  }
}
