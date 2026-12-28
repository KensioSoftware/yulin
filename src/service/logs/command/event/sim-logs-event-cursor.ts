import {
  compareSimLogsEvents,
  type SimLogsStoredEvent,
} from "../../event/sim-logs-event.js";
import {
  requiredSimLogsPosition,
  simLogsPositionText,
  unknownSimLogsToken,
} from "./sim-logs-event-token.js";

/** The place before every event, for a read that found none. */
const start = "start";
const before = "before/";
const after = "after/";

interface SimLogsEventCursorProperties {
  /** Everything the request selected, oldest first. */
  readonly events: readonly SimLogsStoredEvent[];

  readonly limit: number;
  readonly startFromHead: boolean;
  readonly nextToken?: string | undefined;
}

/**
 * One page of a GetLogEvents read, and the tokens either side of it.
 *
 * GetLogEvents pages in both directions, which is why it answers with two
 * tokens rather than one: a caller following `nextForwardToken` walks towards
 * newer events and one following `nextBackwardToken` walks towards older ones.
 * Reaching either end gives the same token back rather than nothing, which is
 * how a caller polling a stream knows to keep the token and ask again.
 *
 * A token is a direction and a place just before or just after one event. The
 * place holds when events around it expire.
 */
export class SimLogsEventCursor {
  readonly events: readonly SimLogsStoredEvent[];
  readonly nextForwardToken: string;
  readonly nextBackwardToken: string;

  constructor(properties: SimLogsEventCursorProperties) {
    const { events, limit, startFromHead, nextToken } = properties;
    const token = nextToken === undefined ? undefined : readToken(nextToken);
    const forward = token?.forward ?? startFromHead;
    const index =
      token === undefined
        ? firstIndex(events, startFromHead)
        : placeIndex(events, token.place);

    this.events = forward
      ? events.slice(index, index + limit)
      : events.slice(Math.max(0, index - limit), index);

    const first = this.events.at(0);
    const last = this.events.at(-1);
    const unmoved = token?.place ?? start;

    this.nextForwardToken = `f/${
      last === undefined ? unmoved : `${after}${simLogsPositionText(last)}`
    }`;
    this.nextBackwardToken = `b/${
      first === undefined ? unmoved : `${before}${simLogsPositionText(first)}`
    }`;
  }
}

/**
 * Where a read with no token starts.
 *
 * Real CloudWatch Logs starts at the newest events unless asked to start from
 * the head, so an unpaged read of a busy stream answers with the end of it.
 */
function firstIndex(
  events: readonly SimLogsStoredEvent[],
  startFromHead: boolean,
): number {
  return startFromHead ? 0 : events.length;
}

function readToken(nextToken: string): {
  readonly forward: boolean;
  readonly place: string;
} {
  const forward = nextToken.startsWith("f/");

  if (!forward && !nextToken.startsWith("b/")) {
    throw unknownSimLogsToken();
  }

  return { forward, place: nextToken.slice(2) };
}

/**
 * How many of the events come before a place.
 */
function placeIndex(
  events: readonly SimLogsStoredEvent[],
  place: string,
): number {
  if (place === start) {
    return 0;
  }

  const isAfter = place.startsWith(after);

  if (!isAfter && !place.startsWith(before)) {
    throw unknownSimLogsToken();
  }

  const position = requiredSimLogsPosition(
    place.slice(isAfter ? after.length : before.length),
  );

  return events.filter((event) => {
    const order = compareSimLogsEvents(event, position);

    return order < 0 || (isAfter && order === 0);
  }).length;
}
