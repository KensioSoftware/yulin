import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import { compareSimLogsEvents } from "../../event/sim-logs-event.js";
import { requiredSimLogsLimit } from "../sim-logs-limit.js";
import type {
  SimFilterLogEventsCommandInput,
  SimLogsFilteredLogEvent,
} from "./event.command.js";
import {
  requiredSimLogsPosition,
  simLogsPositionText,
} from "./sim-logs-event-token.js";

const maximumLimit = 10_000;

/** The earliest `startTime` a newest-first search takes. */
const earliestNewestFirstStart = Date.UTC(2024, 0, 1);

/** What a token from a newest-first search starts with. */
const newestFirstPrefix = "newest-first/";

/**
 * One page of a FilterLogEvents search, and the token that reaches the next.
 *
 * Oldest first is the default. `startFromHead` set to false turns it round, and
 * CloudWatch Logs takes that only with a `startTime` in 2024 or later. The flag
 * counts on the first request only. A token carries the order it was issued
 * in, and that order wins.
 */
export class SimLogsSearchPage {
  readonly events: readonly SimLogsFilteredLogEvent[];
  readonly nextToken: string | undefined;

  constructor(
    input: SimFilterLogEventsCommandInput,
    matched: readonly SimLogsFilteredLogEvent[],
  ) {
    const { nextToken } = input;
    const limit = requiredSimLogsLimit(input.limit, maximumLimit);
    const newestFirst = isNewestFirst(input);
    const prefix = newestFirst ? newestFirstPrefix : "";
    const ordered = matched.toSorted(compareSimLogsEvents);

    if (newestFirst) {
      ordered.reverse();
    }

    const remaining =
      nextToken === undefined
        ? ordered
        : eventsAfter(ordered, nextToken.slice(prefix.length), newestFirst);
    const last = remaining.at(limit - 1);

    this.events = remaining.slice(0, limit);
    this.nextToken =
      last === undefined || remaining.length === limit
        ? undefined
        : `${prefix}${simLogsPositionText(last)}`;
  }
}

/**
 * The events a search reaches after the one a token names.
 */
function eventsAfter(
  ordered: readonly SimLogsFilteredLogEvent[],
  text: string,
  newestFirst: boolean,
): readonly SimLogsFilteredLogEvent[] {
  const position = requiredSimLogsPosition(text);

  return ordered.filter((event) =>
    newestFirst
      ? compareSimLogsEvents(event, position) < 0
      : compareSimLogsEvents(event, position) > 0,
  );
}

function isNewestFirst(input: SimFilterLogEventsCommandInput): boolean {
  const { nextToken, startFromHead, startTime = 0 } = input;

  if (nextToken !== undefined) {
    return nextToken.startsWith(newestFirstPrefix);
  }

  if (startFromHead !== false) {
    return false;
  }

  if (startTime < earliestNewestFirstStart) {
    throw new SimLogsInvalidParameterException(
      "startFromHead can only be false when startTime is on or after " +
        "2024-01-01T00:00:00Z.",
    );
  }

  return true;
}
