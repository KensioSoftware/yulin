import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import { SimLogsFilterPattern } from "../../event/sim-logs-filter-pattern.js";
import type { SimLogsMetricFilterMatch } from "./metric-filter.command.js";

/**
 * How many messages one `TestMetricFilter` request may try.
 */
const maximumMessages = 50;

/**
 * The sample messages a filter pattern matches, with the fields it read.
 *
 * `eventNumber` is the message's position in the request, counted from zero as
 * the CloudWatch Logs API reference shows it.
 */
export function simLogsMetricFilterMatches(
  filterPattern: string | undefined,
  messages: readonly string[] = [],
): readonly SimLogsMetricFilterMatch[] {
  if (filterPattern === undefined) {
    throw invalidField("filterPattern", "Member must not be null");
  }

  if (messages.length === 0 || messages.length > maximumMessages) {
    throw invalidField(
      "logEventMessages",
      `Member must have length between 1 and ${maximumMessages}`,
    );
  }

  if (messages.includes("")) {
    throw invalidField(
      "logEventMessages",
      "Member must have length greater than or equal to 1",
    );
  }

  const pattern = new SimLogsFilterPattern(filterPattern);

  return messages.flatMap((eventMessage, eventNumber) => {
    const match = pattern.match(eventMessage);

    if (match === undefined) {
      return [];
    }

    const { extractedValues } = match;

    return { eventNumber, eventMessage, extractedValues };
  });
}

function invalidField(
  name: string,
  constraint: string,
): SimLogsInvalidParameterException {
  return new SimLogsInvalidParameterException(
    `1 validation error detected: Value at '${name}' failed to satisfy ` +
      `constraint: ${constraint}`,
  );
}
