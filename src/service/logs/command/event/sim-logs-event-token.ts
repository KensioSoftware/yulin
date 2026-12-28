import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import type { SimLogsEventPosition } from "../../event/sim-logs-event.js";

const positionText = /^(?<timestamp>-?\d+)\/(?<eventId>\d+)$/u;

/**
 * How a token writes the event it was issued beside.
 *
 * A token names an event because an offset would move. Events expire from the
 * front of a stream while a caller is still paging through it.
 */
export function simLogsPositionText(position: SimLogsEventPosition): string {
  return `${position.timestamp}/${position.eventId}`;
}

/**
 * Read back the event a token names, which may have expired since.
 */
export function requiredSimLogsPosition(text: string): SimLogsEventPosition {
  const { timestamp, eventId } = positionText.exec(text)?.groups ?? {};

  if (timestamp === undefined || eventId === undefined) {
    throw unknownSimLogsToken();
  }

  return { timestamp: Number(timestamp), eventId };
}

/**
 * The refusal of a token no read here answered with.
 */
export function unknownSimLogsToken(): SimLogsInvalidParameterException {
  return new SimLogsInvalidParameterException(
    "The specified nextToken is not a token this simulation issued",
  );
}
