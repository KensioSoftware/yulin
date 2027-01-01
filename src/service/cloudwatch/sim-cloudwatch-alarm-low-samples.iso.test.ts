import {
  PutMetricAlarmCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";

const startedAt = new Date("2026-08-16T09:00:00.000Z");

/**
 * The state of an alarm on a percentile of slow values, after minutes that
 * each measured so many of them.
 */
async function stateAfter(
  percentile: string,
  samplesByMinute: readonly number[],
): Promise<string | undefined> {
  const simAws = new SimAws();
  const cloudWatch = simAws.cloudWatch();
  const minutes = samplesByMinute.length;

  await simAws.clock().setTo(startedAt);
  await cloudWatch.putMetricData(
    new PutMetricDataCommand({
      Namespace: "Orders",
      MetricData: samplesByMinute.map((samples, minute) => ({
        MetricName: "Latency",
        Values: [90],
        Counts: [samples],
        Timestamp: new Date(startedAt.getTime() + minute * 60_000),
      })),
    }),
  );
  await simAws.clock().advanceBy({ minutes: minutes - 1 });
  await cloudWatch.putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "Slow",
      Namespace: "Orders",
      MetricName: "Latency",
      ExtendedStatistic: percentile,
      Period: 60,
      EvaluationPeriods: minutes,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      EvaluateLowSampleCountPercentile: "ignore",
    }),
  );
  await simAws.clock().advanceBy({ minutes: 1 });

  return cloudWatch.findAlarm("Slow")?.state;
}

describe("SimCloudWatch alarms ignoring low samples", () => {
  it.each<[string, readonly number[], string]>([
    ["p99", [999], "INSUFFICIENT_DATA"],
    ["p99", [1000], "ALARM"],
    ["p99.9", [9999], "INSUFFICIENT_DATA"],
    ["p99.9", [10_000], "ALARM"],
    ["p10", [99], "INSUFFICIENT_DATA"],
    ["p10", [100], "ALARM"],
    // The rule is for percentiles strictly between the two ends.
    ["p0", [1], "ALARM"],
    ["p100", [1], "ALARM"],
    // Each period needs enough of its own.
    ["p99", [500, 500], "INSUFFICIENT_DATA"],
    ["p99", [2000, 500], "INSUFFICIENT_DATA"],
    ["p99", [1000, 1000], "ALARM"],
  ])("on %s over %j samples is in %s", async (percentile, samples, state) => {
    // Given slow values, and an alarm on them.
    // When the alarm evaluates.
    const reached = await stateAfter(percentile, samples);

    // Then it moves only where every period measured enough.
    assertIdentical(reached, state);
  });
});
