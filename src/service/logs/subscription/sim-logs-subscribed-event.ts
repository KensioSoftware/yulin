import type { SimLogsStoredEvent } from "../event/sim-logs-event.js";
import type { SimLogsFilterPattern } from "../event/sim-logs-filter-pattern.js";

/**
 * A log event a subscription filter wants.
 *
 * `extractedFields` is there where the filter pattern is a space-delimited
 * one, and is keyed by the pattern's field names.
 */
export interface SimLogsSubscribedEvent extends SimLogsStoredEvent {
  readonly extractedFields?: Readonly<Record<string, string>>;
}

/**
 * The events a subscription filter's pattern matches, out of the ones written.
 */
export function simLogsSubscribedEvents(
  pattern: SimLogsFilterPattern,
  events: readonly SimLogsStoredEvent[],
): readonly SimLogsSubscribedEvent[] {
  return events.flatMap((event) => {
    const match = pattern.match(event.message);

    if (match === undefined) {
      return [];
    }

    if (pattern.syntax !== "delimited") {
      return event;
    }

    return {
      ...event,
      extractedFields: extractedFields(match.extractedValues),
    };
  });
}

/**
 * The fields a space-delimited pattern read, without the `$` before each name.
 */
function extractedFields(
  values: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(values).map(([name, text]) => [name.slice(1), text]),
  );
}
