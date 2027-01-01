import {
  GetMetricStatisticsCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertNumberBetween,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { SimCloudWatchInvalidParameterValueException } from "../error/sim-cloudwatch.error.js";
import type { SimCloudWatch } from "../sim-cloudwatch.js";

const request = {
  Namespace: "Checkout",
  MetricName: "Latency",
  StartTime: new Date("2026-08-16T09:00:00.000Z"),
  EndTime: new Date("2026-08-16T09:01:00.000Z"),
  Period: 60,
};
const Timestamp = new Date("2026-08-16T09:00:10.000Z");

/** A simulated CloudWatch holding latencies of 1 to 100 milliseconds. */
async function withLatencies(): Promise<SimCloudWatch> {
  const cloudWatch = new SimAws().cloudWatch();

  await cloudWatch.putMetricData(
    new PutMetricDataCommand({
      Namespace: request.Namespace,
      MetricData: [
        {
          MetricName: request.MetricName,
          Timestamp,
          Values: Array.from({ length: 100 }, (_, index) => index + 1),
        },
      ],
    }),
  );

  return cloudWatch;
}

async function read(
  cloudWatch: SimCloudWatch,
  statistic: string,
): Promise<number | undefined> {
  const { Datapoints } = await cloudWatch.getMetricStatistics(
    new GetMetricStatisticsCommand({
      ...request,
      ExtendedStatistics: [statistic],
    }),
  );

  // oxlint-disable-next-line security/detect-object-injection
  return Datapoints?.at(0)?.ExtendedStatistics?.[statistic];
}

describe("SimCloudWatch extended statistics", () => {
  it.each([
    ["p50", 50],
    ["p99", 99],
    ["p100", 100],
    ["tm90", 45.5],
    ["TM(10%:90%)", 50.5],
    ["TM(:90%)", 45.5],
    ["TM(50:)", 75.5],
    ["IQM", 50.5],
    ["tc90", 90],
    ["TC(10:20)", 10],
    ["ts90", 4095],
    ["TS(98:100)", 199],
    ["wm90", 49.5],
    ["WM(10%:90%)", 50.5],
    ["PR(:25)", 25],
    ["PR(10:60)", 50],
  ])("reads %s within a value of its definition", async (statistic, about) => {
    // Given a hundred latencies, one of each whole millisecond up to 100.
    const cloudWatch = await withLatencies();

    // When the statistic is read.
    const value = await read(cloudWatch, statistic);

    // Then it is where the definition puts it, to within one observation.
    assertNumberBetween(value ?? NaN, about - 1, about + 1);
  });

  it("has no percentile for values it was given only a summary of", async () => {
    // Given a statistic set, which says nothing about the values between its
    // extremes.
    const cloudWatch = new SimAws().cloudWatch();

    await cloudWatch.putMetricData(
      new PutMetricDataCommand({
        Namespace: request.Namespace,
        MetricData: [
          {
            MetricName: request.MetricName,
            Timestamp,
            StatisticValues: {
              SampleCount: 10,
              Sum: 100,
              Minimum: 1,
              Maximum: 50,
            },
          },
        ],
      }),
    );

    // When a percentile is read.
    const { Datapoints } = await cloudWatch.getMetricStatistics(
      new GetMetricStatisticsCommand({
        ...request,
        ExtendedStatistics: ["p99"],
      }),
    );

    // Then there is no datapoint, as on real CloudWatch.
    assertArrayEmpty(Datapoints ?? []);
  });

  it.each([
    ["p90", 5],
    ["IQM", 5],
    ["TM(25%:75%)", 5],
    ["TC(25%:75%)", 2],
    ["TS(25%:75%)", 10],
    ["tc90", 3.6],
    ["WM(25%:75%)", 5],
  ])("reads %s from one repeated value", async (statistic, expected) => {
    // Given a statistic set whose extremes meet.
    const cloudWatch = new SimAws().cloudWatch();

    await cloudWatch.putMetricData(
      new PutMetricDataCommand({
        Namespace: request.Namespace,
        MetricData: [
          {
            MetricName: request.MetricName,
            Timestamp,
            StatisticValues: {
              SampleCount: 4,
              Sum: 20,
              Minimum: 5,
              Maximum: 5,
            },
          },
        ],
      }),
    );

    // When the statistic is read.
    // Then the range holds its share of the four, each of them that value.
    assertIdentical(await read(cloudWatch, statistic), expected);
  });

  it.each(["p101", "p", "q50", "TM(10:x)", "TM(:)", "TM(10%:120%)", "PR(1)"])(
    "refuses %s",
    async (statistic) => {
      // Given a statistic CloudWatch has no such form of.
      const cloudWatch = await withLatencies();

      // When it is read.
      const error = await assertThrowsErrorAsync(
        async () => await read(cloudWatch, statistic),
      );

      // Then it is refused.
      assertInstanceOf(error, SimCloudWatchInvalidParameterValueException);
    },
  );
});
