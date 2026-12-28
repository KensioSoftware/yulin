import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import { compareSimLogsEvents } from "../../event/sim-logs-event.js";
import type {
  SimFilterLogEventsCommandInput,
  SimLogsFilteredLogEvent,
} from "./event.command.js";

/** The earliest `startTime` a newest-first search takes. */
const earliestNewestFirstStart = Date.UTC(2024, 0, 1);

/**
 * The order FilterLogEvents answers in.
 *
 * Oldest first is the default. `startFromHead` set to false turns it round, and
 * CloudWatch Logs takes that only with a `startTime` in 2024 or later.
 */
export function simLogsSearchOrder(
  input: SimFilterLogEventsCommandInput,
): (left: SimLogsFilteredLogEvent, right: SimLogsFilteredLogEvent) => number {
  if (input.startFromHead !== false) {
    return compareSimLogsEvents;
  }

  if ((input.startTime ?? 0) < earliestNewestFirstStart) {
    throw new SimLogsInvalidParameterException(
      "startFromHead can only be false when startTime is on or after " +
        "2024-01-01T00:00:00Z.",
    );
  }

  return newestFirst;
}

function newestFirst(
  left: SimLogsFilteredLogEvent,
  right: SimLogsFilteredLogEvent,
): number {
  return compareSimLogsEvents(right, left);
}
