import type { SimLogsRejectedLogEventsInfo } from "../command/event/event.command.js";
import type { SimLogsLogGroup } from "../group/sim-logs-log-group.js";
import { simLogsMillisecondsPerDay } from "../group/sim-logs-event-expiry.js";
import type { SimLogsStoredEvent } from "./sim-logs-event.js";

const maximumFutureMilliseconds = 2 * 60 * 60 * 1000;
const maximumAgeMilliseconds = 14 * simLogsMillisecondsPerDay;

interface SimLogsAcceptedEventsProperties {
  /** A batch already checked, in ascending order. */
  readonly events: readonly SimLogsStoredEvent[];
  readonly group: SimLogsLogGroup;
  readonly now: number;
}

/**
 * The events of a batch a log group takes, and which ones it turned away.
 *
 * An event more than two hours ahead is too new. One more than 14 days old, or
 * older than the group's retention, is too old. The request succeeds whatever
 * was turned away, and `rejectedLogEventsInfo` is how a caller finds out.
 */
export class SimLogsAcceptedEvents {
  readonly events: readonly SimLogsStoredEvent[];
  readonly rejectedLogEventsInfo: SimLogsRejectedLogEventsInfo | undefined;

  constructor(properties: SimLogsAcceptedEventsProperties) {
    const { events, group, now } = properties;
    const olderThan = (timestamp: number): number =>
      events.filter((event) => event.timestamp < timestamp).length;

    const tooOld = olderThan(now - maximumAgeMilliseconds);
    const expired = olderThan(group.oldestKeptTimestamp);
    // Timestamps are whole milliseconds, and one exactly two hours ahead is
    // still taken.
    const tooNew = olderThan(now + maximumFutureMilliseconds + 1);

    this.events = events.slice(Math.max(tooOld, expired), tooNew);
    this.rejectedLogEventsInfo =
      this.events.length === events.length
        ? undefined
        : {
            tooNewLogEventStartIndex:
              tooNew === events.length ? undefined : tooNew,
            tooOldLogEventEndIndex: endIndex(tooOld),
            expiredLogEventEndIndex: endIndex(expired),
          };
  }
}

/** Where a run of old events ends, or undefined where there were none. */
function endIndex(count: number): number | undefined {
  return count === 0 ? undefined : count;
}
