import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
} from "../../error/sim-cloudwatch.error.js";
import type { SimCloudWatchMetricDataQueryInput } from "./query.command.js";

/**
 * How real CloudWatch orders the values in a result when nothing says
 * otherwise.
 */
const timestampDescending = "TimestampDescending";
const timestampAscending = "TimestampAscending";

/**
 * How many queries real CloudWatch takes in one request.
 */
const maximumQueries = 500;

/**
 * Read the queries a request carries, refusing one that carries none.
 */
export function requiredSimCloudWatchQueries(
  queries: readonly SimCloudWatchMetricDataQueryInput[] | undefined,
): readonly SimCloudWatchMetricDataQueryInput[] {
  if (queries === undefined || queries.length === 0) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "The parameter MetricDataQueries must be present and not empty.",
    );
  }

  if (queries.length > maximumQueries) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter MetricDataQueries may hold at most ${maximumQueries} ` +
        `queries, and ${queries.length} were given.`,
    );
  }

  return queries;
}

/**
 * Whether the request asked for its values oldest first.
 */
export function simCloudWatchScansAscending(
  scanBy: string | undefined,
): boolean {
  if (scanBy === undefined || scanBy === timestampDescending) {
    return false;
  }

  if (scanBy === timestampAscending) {
    return true;
  }

  throw new SimCloudWatchInvalidParameterValueException(
    `The parameter ScanBy must be ${timestampAscending} or ` +
      `${timestampDescending}.`,
  );
}
