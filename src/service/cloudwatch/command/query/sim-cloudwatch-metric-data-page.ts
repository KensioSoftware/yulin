import {
  SimCloudWatchInvalidNextToken,
  SimCloudWatchInvalidParameterValueException,
} from "../../error/sim-cloudwatch.error.js";
import type {
  SimCloudWatchMetricDataResult,
  SimGetMetricDataCommandInput,
} from "./query.command.js";

/**
 * The most datapoints one response holds, and how many it holds when a request
 * does not say.
 */
const maximumDatapoints = 100_800;

/**
 * One page of GetMetricData, and the token that reaches the next one.
 */
export interface SimCloudWatchMetricDataPage {
  readonly results: readonly SimCloudWatchMetricDataResult[];
  readonly nextToken: string | undefined;
}

/**
 * Take the page of results a request asked for.
 *
 * A page holds up to `MaxDatapoints` values across every metric. It reports
 * every query, and the ones with values still to come say `PartialData`. A
 * caller joins the values of one Id across pages.
 *
 * CloudWatch returns no `NextToken` for a math expression. Its values all come
 * on the first page and count towards no limit.
 */
export function simCloudWatchMetricDataPage(
  results: readonly SimCloudWatchMetricDataResult[],
  expressionIds: ReadonlySet<string>,
  request: Pick<SimGetMetricDataCommandInput, "MaxDatapoints" | "NextToken">,
): SimCloudWatchMetricDataPage {
  const isExpression = ({ Id }: SimCloudWatchMetricDataResult): boolean =>
    expressionIds.has(Id);
  const total = results
    .filter((result) => !isExpression(result))
    .reduce((sum, { Values }) => sum + Values.length, 0);
  const start = pageStart(request.NextToken, total);
  const end = start + pageSize(request.MaxDatapoints);
  let before = 0;

  const paged = results.map((result) => {
    if (isExpression(result)) {
      return start === 0 ? result : { ...result, Timestamps: [], Values: [] };
    }

    const from = Math.max(start - before, 0);
    const to = Math.max(end - before, 0);

    before += result.Values.length;

    return {
      ...result,
      Timestamps: result.Timestamps.slice(from, to),
      Values: result.Values.slice(from, to),
      StatusCode: to < result.Values.length ? "PartialData" : "Complete",
    };
  });

  return { results: paged, nextToken: end < total ? String(end) : undefined };
}

function pageSize(maxDatapoints: number | undefined): number {
  if (maxDatapoints === undefined) {
    return maximumDatapoints;
  }

  if (
    !Number.isSafeInteger(maxDatapoints) ||
    maxDatapoints < 1 ||
    maxDatapoints > maximumDatapoints
  ) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter MaxDatapoints must be a whole number between 1 and ` +
        `${maximumDatapoints}.`,
    );
  }

  return maxDatapoints;
}

function pageStart(nextToken: string | undefined, total: number): number {
  if (nextToken === undefined) {
    return 0;
  }

  const start = Number(nextToken);

  if (
    !Number.isSafeInteger(start) ||
    start < 1 ||
    start >= total ||
    String(start) !== nextToken
  ) {
    throw new SimCloudWatchInvalidNextToken(
      "The parameter NextToken is not a token this simulation issued.",
    );
  }

  return start;
}
