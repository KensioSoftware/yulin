import type { MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  GetMetricDataCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchUnsimulatedInputException,
} from "../error/sim-cloudwatch.error.js";

const start = new Date("2026-08-16T09:00:00.000Z");

function metric(Id: string, Period: number): MetricDataQuery {
  return {
    Id,
    ReturnData: false,
    MetricStat: {
      Metric: { Namespace: "Orders", MetricName: Id },
      Period,
      Stat: "Sum",
    },
  };
}

/** What an expression is refused with, beside a metric m1 with one value. */
async function refusal(
  Expression: string,
  others: readonly MetricDataQuery[] = [],
): Promise<Error> {
  const cloudWatch = new SimAws().cloudWatch();

  await cloudWatch.putMetricData(
    new PutMetricDataCommand({
      Namespace: "Orders",
      MetricData: [{ MetricName: "m1", Value: 1, Timestamp: start }],
    }),
  );

  const command = new GetMetricDataCommand({
    StartTime: start,
    EndTime: new Date(start.getTime() + 60_000),
    MetricDataQueries: [metric("m1", 60), { Id: "e1", Expression }, ...others],
  });

  return await assertThrowsErrorAsync(
    async () => await cloudWatch.getMetricData(command),
  );
}

describe("SimCloudWatch metric math refusals", () => {
  it.each([
    ["m1 +", "ends too early"],
    ["m1 m1", "out of place"],
    ["(m1", "ends too early"],
    ["[m1", "ends too early"],
    [")", "out of place"],
    ["m1 # 2", "cannot be read"],
    ["m1 * m9", "m9"],
    ["e1 + m1", "depends on itself"],
    ["1 + 1", "Period"],
    ["SUM(m1)", "single number"],
    ["'text'", "Period"],
    ["m1 * 'text'", "is text"],
    ["NOPE(m1)", "no function named NOPE"],
    ["NOPE()", "Period"],
    ["m1 + NOPE()", "taking nothing"],
    ["SUM(m1) + [m1, 2]", "not numbers"],
    ["TIME_SERIES(1, 2)", "at most 1 parameter,"],
    ["IF(m1, 1, 2, 3)", "at most 3 parameters,"],
    ["m1 + NOPE(1, 2)", "NOPE takes"],
    ["[m1] + [m1]", "given two"],
    ["m1 + ABS(1)", "ABS takes"],
    ["m1 + SUM(1)", "SUM takes"],
    ["m1 + SUM()", "SUM takes"],
    ["m1 + IF(m1)", "IF takes"],
    ["IF([m1], 1, 2)", "The condition of IF"],
    ["IF(1, 2, m1)", "a condition that is a number"],
    ["METRICS(m1)", "METRICS takes text"],
    ["m1 * PERIOD(3)", "PERIOD takes"],
    ["m1 + FILL(m1)", "FILL takes"],
    ["m1 + FILL(1, 0)", "FILL takes"],
    ["FILL(m1, [m1])", "FILL fills"],
    ["TIME_SERIES(m1)", "TIME_SERIES"],
    ["m1 * DAY()", "DAY takes one"],
    ["m1 * DAY(0)", "What DAY reads"],
    ["m1 * DAY(m1, m1)", "DAY takes at most"],
    ["m1 * METRIC_COUNT(m1)", "METRIC_COUNT"],
  ])("refuses %s", async (expression, because) => {
    // Given an expression CloudWatch could not evaluate.
    // When it is asked for.
    const error = await refusal(expression);

    // Then the request is refused, saying what is wrong with it.
    assertInstanceOf(error, SimCloudWatchInvalidParameterValueException);
    assertStringIncludes(error.message, because);
  });

  it.each([
    "SORT(METRICS(), SUM, DESC)",
    "SEARCH('Orders', 'Sum')",
    "ANOMALY_DETECTION_BAND(m1)",
    "SELECT SUM(Failed) FROM Orders",
  ])("refuses %s as not simulated", async (expression) => {
    // Given an expression CloudWatch evaluates and this does not.
    // When it is asked for.
    const error = await refusal(expression);

    // Then it says so by name.
    assertInstanceOf(error, SimCloudWatchUnsimulatedInputException);
  });

  it("refuses an expression over a mixture of periods", async () => {
    // Given an expression over a minute and a five-minute metric.
    const error = await refusal("m1 + slow", [metric("slow", 300)]);

    // Then it is refused as not simulated.
    assertInstanceOf(error, SimCloudWatchUnsimulatedInputException);
  });
});
