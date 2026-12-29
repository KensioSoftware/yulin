import {
  compareSimLogsEvents,
  simLogsEventsSizeBytes,
  type SimLogsStoredEvent,
} from "../event/sim-logs-event.js";
import type { SimLogsEventExpiry } from "../group/sim-logs-event-expiry.js";

interface SimLogsLogStreamProperties {
  readonly logStreamName: string;
  readonly arn: string;
  readonly creationTime: number;

  /** When the events of the group holding this stream expire. */
  readonly expiry: SimLogsEventExpiry;
}

/**
 * One log stream inside a simulated log group.
 *
 * Events are held in the order they arrived and read back oldest first. Real
 * CloudWatch Logs only requires a single batch to be in ascending order, so a
 * later batch may carry older events than one already accepted, and reading is
 * where the two are put back in order.
 */
export class SimLogsLogStream {
  readonly logStreamName: string;
  readonly arn: string;
  readonly creationTime: number;

  readonly #expiry: SimLogsEventExpiry;
  #events: readonly SimLogsStoredEvent[] = [];
  #lastIngestionTime: number | undefined;
  #acceptedBatches = 0;

  constructor(properties: SimLogsLogStreamProperties) {
    this.logStreamName = properties.logStreamName;
    this.arn = properties.arn;
    this.creationTime = properties.creationTime;
    this.#expiry = properties.expiry;
  }

  /**
   * Every event on this stream that has yet to expire, oldest first.
   */
  get events(): readonly SimLogsStoredEvent[] {
    this.dropExpired();

    return this.#events.toSorted(compareSimLogsEvents);
  }

  /**
   * How many bytes of log data this stream holds.
   */
  get storedBytes(): number {
    this.dropExpired();

    return simLogsEventsSizeBytes(this.#events);
  }

  /**
   * The timestamp of the oldest event, or undefined on a stream nothing has
   * been written to.
   */
  get firstEventTimestamp(): number | undefined {
    return this.events.at(0)?.timestamp;
  }

  /**
   * The timestamp of the newest event.
   */
  get lastEventTimestamp(): number | undefined {
    return this.events.at(-1)?.timestamp;
  }

  /**
   * When this stream last accepted a batch.
   */
  get lastIngestionTime(): number | undefined {
    return this.#lastIngestionTime;
  }

  /**
   * The token a caller would send with its next batch.
   *
   * Real CloudWatch Logs stopped requiring the sequence token in 2023 and
   * ignores whatever a caller sends, so this is only here to be reported: a
   * caller that still chains one batch to the next gets a token back to chain
   * with. It is undefined until the stream has taken a batch, as the real one
   * is.
   */
  get uploadSequenceToken(): string | undefined {
    return this.#acceptedBatches === 0
      ? undefined
      : String(this.#acceptedBatches).padStart(20, "0");
  }

  /**
   * Take a batch of events onto this stream.
   */
  append(events: readonly SimLogsStoredEvent[], ingestionTime: number): void {
    if (events.length === 0) {
      return;
    }

    this.#events = [...this.#events, ...events];
    this.#lastIngestionTime = ingestionTime;
    this.#acceptedBatches += 1;
  }

  /**
   * Remove the events that have expired.
   *
   * An event that has gone stays gone when the group's retention is later
   * lengthened.
   */
  dropExpired(): void {
    const oldestKept = this.#expiry.oldestKept();

    this.#events = this.#events.filter(
      (event) => event.timestamp >= oldestKept,
    );
  }
}
