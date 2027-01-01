import type { MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import {
  SimCloudWatchInvalidParameterCombinationException,
  SimCloudWatchUnsimulatedInputException,
} from "./error/sim-cloudwatch.error.js";

const startedAt = new Date("2026-08-16T09:00:00.000Z");

function metric(Id: string, MetricName: string): MetricDataQuery {
  return {
    Id,
    ReturnData: false,
    MetricStat: {
      Metric: { Namespace: "Orders", MetricName },
      Period: 60,
      Stat: "Sum",
    },
  };
}

const errorRate = [
  { Id: "rate", Expression: "100 * failed / placed", Label: "Error rate" },
  metric("failed", "Failed"),
  metric("placed", "Placed"),
];

async function putAlarm(
  simAws: SimAws,
  overrides: Partial<PutMetricAlarmCommand["input"]>,
): Promise<void> {
  await simAws.cloudWatch().putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "Watched",
      EvaluationPeriods: 1,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      ...overrides,
    }),
  );
}

async function publishMinute(
  simAws: SimAws,
  values: Readonly<Record<string, readonly number[]>>,
): Promise<void> {
  await simAws.cloudWatch().putMetricData(
    new PutMetricDataCommand({
      Namespace: "Orders",
      MetricData: Object.entries(values).map(([MetricName, Values]) => ({
        MetricName,
        Values: [...Values],
      })),
    }),
  );
  await simAws.clock().advanceBy({ minutes: 1 });
}

describe("SimCloudWatch alarms on more than a plain statistic", () => {
  it("fires on a metric math expression", async () => {
    // Given an alarm on an error rate above 5%.
    const simAws = new SimAws();

    await simAws.clock().setTo(startedAt);
    await putAlarm(simAws, { Metrics: errorRate });

    // When a minute has a rate of 2%, and the next 20%.
    await publishMinute(simAws, { Failed: [2], Placed: [100] });

    const afterLow = simAws.cloudWatch().findAlarm("Watched")?.state;

    await publishMinute(simAws, { Failed: [2], Placed: [10] });

    // Then only the second fires it, for the rate it came to.
    const alarm = simAws.cloudWatch().findAlarm("Watched");

    assertIdentical(afterLow, "OK");
    assertIdentical(alarm?.state, "ALARM");
    assertStringIncludes(alarm.stateReason, "[20.0 (16/08/26 09:01:00)]");
  });

  it("describes the queries it was given", async () => {
    // Given an alarm on an expression.
    const simAws = new SimAws();

    await putAlarm(simAws, { Metrics: errorRate });

    // When it is described.
    const { MetricAlarms } = await simAws
      .cloudWatch()
      .describeAlarms(new DescribeAlarmsCommand({}));

    // Then it has the queries and no metric of its own.
    assertArrayEquals(
      MetricAlarms?.at(0)?.Metrics?.map((query) => query.Id),
      ["rate", "failed", "placed"],
    );
    assertIdentical(
      MetricAlarms.at(0)?.Metrics?.at(0)?.Expression,
      "100 * failed / placed",
    );
    assertUndefined(MetricAlarms.at(0)?.MetricName);
  });

  it("fires on a percentile the average hides", async () => {
    // Given an alarm on the 95th percentile.
    const simAws = new SimAws();

    await simAws.clock().setTo(startedAt);
    await putAlarm(simAws, {
      Namespace: "Orders",
      MetricName: "Latency",
      Period: 60,
      ExtendedStatistic: "p95",
    });

    // When one value in ten is slow.
    await publishMinute(simAws, { Latency: [1, 1, 1, 1, 1, 1, 1, 1, 1, 9] });

    // Then it fires.
    assertIdentical(simAws.cloudWatch().findAlarm("Watched")?.state, "ALARM");
  });

  it.each<[string, Partial<PutMetricAlarmCommand["input"]>]>([
    [
      "metric",
      {
        Namespace: "Orders",
        MetricName: "Latency",
        Period: 60,
        ExtendedStatistic: "p99",
      },
    ],
    [
      "query",
      {
        Metrics: [
          {
            Id: "slow",
            MetricStat: {
              Metric: { Namespace: "Orders", MetricName: "Latency" },
              Period: 60,
              Stat: "p99",
            },
          },
        ],
      },
    ],
  ])("sits out a %s percentile over too few values", async (_kind, watched) => {
    // Given an alarm on p99, which needs 1,000 values to be meaningful.
    const simAws = new SimAws();

    await simAws.clock().setTo(startedAt);
    await putAlarm(simAws, {
      ...watched,
      EvaluateLowSampleCountPercentile: "ignore",
    });

    // When a minute has two slow values in it.
    await publishMinute(simAws, { Latency: [90, 95] });

    // Then the alarm keeps its state, and reads back as it was put.
    assertIdentical(
      simAws.cloudWatch().findAlarm("Watched")?.state,
      "INSUFFICIENT_DATA",
    );
    const { MetricAlarms } = await simAws
      .cloudWatch()
      .describeAlarms(new DescribeAlarmsCommand({}));

    assertIdentical(
      MetricAlarms?.at(0)?.EvaluateLowSampleCountPercentile,
      "ignore",
    );
  });

  it.each<[string, Partial<PutMetricAlarmCommand["input"]>, string]>([
    [
      "two queries that return data",
      {
        Metrics: [
          { Id: "e1", Expression: "a * 2" },
          { ...metric("a", "A"), ReturnData: true },
        ],
      },
      "Exactly",
    ],
    ["no query that returns data", { Metrics: [metric("a", "A")] }, "Exactly"],
    ["no queries", { Metrics: [] }, "Exactly"],
    [
      "an expression over a name that is not there",
      { Metrics: [{ Id: "e1", Expression: "a + b" }, metric("a", "A")] },
      "names b",
    ],
    [
      "an expression giving several series",
      {
        Metrics: [
          { Id: "e1", Expression: "METRICS() * 2" },
          metric("a", "A"),
          metric("b", "B"),
        ],
      },
      "2 time series",
    ],
    [
      "more metrics than an alarm takes",
      {
        Metrics: [
          { Id: "e1", Expression: "SUM(METRICS())" },
          ...Array.from({ length: 11 }, (_, index) =>
            metric(`m${index}`, `M${index}`),
          ),
        ],
      },
      "10 metrics",
    ],
    [
      "more than a day of short periods",
      { Metrics: errorRate, EvaluationPeriods: 1441 },
      "86400",
    ],
    [
      "a plain statistic named as an extended one",
      {
        Namespace: "Orders",
        MetricName: "Latency",
        Period: 60,
        ExtendedStatistic: "Sum",
      },
      "goes in Statistic",
    ],
    [
      "a low sample rule that is not one",
      {
        Namespace: "Orders",
        MetricName: "Latency",
        Period: 60,
        ExtendedStatistic: "p99",
        EvaluateLowSampleCountPercentile: "skip",
      },
      "evaluate or ignore",
    ],
  ])("refuses %s", async (_what, input, because) => {
    // Given an alarm CloudWatch would refuse.
    // When it is put.
    const error = await assertThrowsErrorAsync(async () => {
      await putAlarm(new SimAws(), input);
    });

    // Then it is refused, saying why.
    assertStringIncludes(error.message, because);
  });

  it("refuses Metrics beside a metric, and both kinds of statistic", async () => {
    // Given parameters that cannot go together.
    // When each pair is put.
    const metrics = await assertThrowsErrorAsync(async () => {
      await putAlarm(new SimAws(), {
        Metrics: errorRate,
        Namespace: "Orders",
      });
    });
    const statistics = await assertThrowsErrorAsync(async () => {
      await putAlarm(new SimAws(), {
        Namespace: "Orders",
        MetricName: "Latency",
        Period: 60,
        Statistic: "Sum",
        ExtendedStatistic: "p99",
      });
    });

    // Then both are refused.
    assertInstanceOf(
      metrics,
      SimCloudWatchInvalidParameterCombinationException,
    );
    assertInstanceOf(
      statistics,
      SimCloudWatchInvalidParameterCombinationException,
    );
  });

  it("refuses a query on another account, and one asking for both kinds", async () => {
    // Given a query naming another account, and one holding a metric and an
    // expression.
    const query = { ...metric("a", "A"), ReturnData: true };

    // When each is put.
    const elsewhere = await assertThrowsErrorAsync(async () => {
      await putAlarm(new SimAws(), {
        Metrics: [{ ...query, AccountId: "111111111111" }],
      });
    });
    const both = await assertThrowsErrorAsync(async () => {
      await putAlarm(new SimAws(), {
        Metrics: [{ ...query, Expression: "a" }],
      });
    });

    // Then each is refused for its own reason.
    assertInstanceOf(elsewhere, SimCloudWatchUnsimulatedInputException);
    assertInstanceOf(both, SimCloudWatchInvalidParameterCombinationException);
  });

  it("refuses reason data that is not JSON", async () => {
    // Given an alarm.
    const simAws = new SimAws();

    await putAlarm(simAws, { Metrics: errorRate });

    // When its state is forced with reason data that does not parse.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.cloudWatch().setAlarmState({
          input: {
            AlarmName: "Watched",
            StateValue: "ALARM",
            StateReason: "Forced",
            StateReasonData: "{",
          },
        }),
    );

    // Then it is refused.
    assertIdentical(error.name, "InvalidFormatFault");
  });

  it("takes a sliding window, which every alarm has", async () => {
    // Given the window an alarm gets by default, named.
    const simAws = new SimAws();

    // When the alarm is put.
    await simAws.cloudWatch().putMetricAlarm({
      input: {
        AlarmName: "Watched",
        Metrics: errorRate,
        EvaluationPeriods: 1,
        Threshold: 5,
        ComparisonOperator: "GreaterThanThreshold",
        EvaluationWindow: { SlidingWindow: {} },
      },
    });

    // Then it is there.
    assertArrayLength(simAws.cloudWatch().allAlarms(), 1);
  });
});
