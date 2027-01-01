import type { MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  GetMetricDataCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertNumberBetween,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";

/** A value a minute, where `undefined` is a minute nothing is published in. */
type Minutes = readonly (number | undefined)[];

const start = new Date("2026-08-16T09:00:00.000Z");
const _ = undefined;

function minute(index: number): Date {
  return new Date(start.getTime() + index * 60_000);
}

/**
 * What some queries come to, minute by minute, over metrics named m1, m2 and
 * so on.
 */
async function evaluate(
  metrics: readonly Minutes[],
  queries: readonly MetricDataQuery[],
): Promise<readonly Minutes[]> {
  const cloudWatch = new SimAws().cloudWatch();
  const namespace = faker.string.uuid();
  const length = Math.max(...metrics.map((values) => values.length));

  await cloudWatch.putMetricData(
    new PutMetricDataCommand({
      Namespace: namespace,
      MetricData: metrics.flatMap((values, metric) =>
        values.flatMap((value, index) =>
          value === undefined
            ? []
            : {
                MetricName: `m${metric + 1}`,
                Value: value,
                Timestamp: minute(index),
              },
        ),
      ),
    }),
  );

  const read = await cloudWatch.getMetricData(
    new GetMetricDataCommand({
      StartTime: start,
      EndTime: minute(length),
      ScanBy: "TimestampAscending",
      MetricDataQueries: [
        ...metrics.map((_values, metric) => ({
          Id: `m${metric + 1}`,
          ReturnData: false,
          MetricStat: {
            Metric: { Namespace: namespace, MetricName: `m${metric + 1}` },
            Period: 60,
            Stat: "Sum",
          },
        })),
        ...queries,
      ],
    }),
  );

  return (read.MetricDataResults ?? []).map(({ Timestamps, Values }) =>
    Array.from({ length }, (_value, index) => {
      const at = Timestamps.findIndex(
        (instant) => instant.getTime() === minute(index).getTime(),
      );

      return at === -1 ? undefined : Values.at(at);
    }),
  );
}

describe("SimCloudWatch metric math", () => {
  it.each<[string, readonly Minutes[], Minutes]>([
    // Arithmetic, where one missing side counts as 0 and two leave a gap.
    [
      "m1 + m2 * 2",
      [
        [1, 2, _],
        [10, _, _],
      ],
      [21, 2, _],
    ],
    ["(m1 - 1) / 2", [[5, 3]], [2, 1]],
    [
      "100 * m2 / m1",
      [
        [10, 20],
        [1, 5],
      ],
      [10, 25],
    ],
    ["-m1 ^ 2", [[3]], [-9]],
    ["m1 ^ -1", [[4]], [0.25]],
    ["m1 * 1.5e1 + .5", [[2]], [30.5]],
    // The comparisons AWS works through in its metric math guide.
    [
      "m1 < m2",
      [
        [30, 20, 0, 0],
        [20, _, 20, _],
      ],
      [0, 0, 1, 0],
    ],
    ["m1 >= 30", [[30, 20, 0, 0]], [1, 0, 0, 0]],
    [
      "m1 > 15 AND m2 > 15",
      [
        [30, 20, 0, 0],
        [20, _, 20, _],
      ],
      [1, 0, 0, 0],
    ],
    ["m1 == 1 || m1 != 2", [[1, 2, 3]], [1, 0, 1]],
    ["m1 <= 2 OR m1 > 3", [[2, 3, 4]], [1, 0, 1]],
    // The IF examples from the same guide.
    [
      "IF(m1, m2, m3)",
      [
        [1, 1, 0, 0, _],
        [30, _, 0, 0, 30],
        [0, 0, 20, _, 20],
      ],
      [30, 0, 20, 0, _],
    ],
    [
      "IF(m1, 5, m2)",
      [
        [1, 1, 0, 0, _],
        [0, 0, 20, _, 20],
      ],
      [5, 5, 20, _, _],
    ],
    [
      "IF(m1, m2, 5)",
      [
        [1, 1, 0, 0, _],
        [30, _, 0, 0, 30],
      ],
      [30, 0, 5, 5, _],
    ],
    ["IF(m1 > 1, m1)", [[1, 2, 3]], [_, 2, 3]],
    ["IF(1, m1, m2)", [[1], [2]], [1]],
    ["IF(0, m1, m2)", [[1], [2]], [2]],
    ["IF(0, m1)", [[1]], [_]],
    // Functions over one time series.
    ["ABS(m1)", [[-1, 2]], [1, 2]],
    ["CEIL(m1) + FLOOR(m1)", [[1.5]], [3]],
    ["LOG10(m1)", [[100]], [2]],
    ["LOG(m1)", [[1]], [0]],
    ["DIFF(m1)", [[1, 4, 9]], [_, 3, 5]],
    ["DIFF_TIME(m1)", [[1, _, 9]], [_, _, 120]],
    ["RATE(m1)", [[0, 60, _, 180]], [_, 1, _, 1]],
    ["RUNNING_SUM(m1)", [[1, 2, _, 3]], [1, 3, _, 6]],
    ["m1 / SUM(m1)", [[1, 3]], [0.25, 0.75]],
    ["m1 - AVG(m1)", [[2, 4]], [-1, 1]],
    ["m1 * MIN(m1) + MAX(m1)", [[2, 4]], [8, 12]],
    ["m1 * STDDEV(m1)", [[2, 4]], [2, 4]],
    ["m1 * DATAPOINT_COUNT(m1)", [[2, _, 4]], [4, _, 8]],
    ["m1 * PERIOD(m1)", [[2]], [120]],
    // FILL.
    ["FILL(m1, 0)", [[1, _, 3]], [1, 0, 3]],
    [
      "FILL(m1, m2)",
      [
        [1, _, 3],
        [7, 8, 9],
      ],
      [1, 8, 3],
    ],
    ["FILL(m1, REPEAT)", [[_, 1, _, 3]], [_, 1, 1, 3]],
    ["FILL(m1, LINEAR)", [[_, 1, _, 3, _]], [_, 1, 2, 3, _]],
    [
      "SUM(FILL(METRICS(), 1))",
      [
        [1, _],
        [_, 5],
      ],
      [2, 6],
    ],
    // Arrays.
    [
      "SUM([m1, m2])",
      [
        [1, 2, _],
        [10, _, _],
      ],
      [11, 2, _],
    ],
    ["SUM(METRICS())", [[1], [10], [100]], [111]],
    ["SUM(METRICS('m1'))", [[1], [10]], [1]],
    [
      "AVG([m1, m2])",
      [
        [4, 4],
        [2, _],
      ],
      [3, 2],
    ],
    ["MAX([m1 * 10, m2])", [[1], [2]], [10]],
    ["SUM(METRICS() * 2)", [[1], [2]], [6]],
    ["SUM(2 * METRICS())", [[1], [2]], [6]],
    ["SUM(ABS([METRICS(), m1]))", [[-1], [-2]], [4]],
    ["m1 * METRIC_COUNT(METRICS())", [[3], [1]], [6]],
    ["FIRST(METRICS()) - LAST(METRICS())", [[5], [2]], [3]],
    // Constants and dates.
    ["TIME_SERIES(3) + m1 * 0", [[1, 1]], [3, 3]],
    ["m1 * 0 + HOUR(m1) * 100 + MINUTE(m1)", [[1, 1]], [900, 901]],
    ["m1 * 0 + DAY(m1)", [[1]], [7]],
    ["YEAR(m1) * 10000 + MONTH(m1) * 100 + DATE(m1)", [[1]], [20_260_816]],
    ["EPOCH(m1)", [[1]], [start.getTime() / 1000]],
  ])("evaluates %s", async (expression, metrics, expected) => {
    // Given some metrics, a value a minute.
    // When the expression is evaluated over them.
    const [values] = await evaluate(metrics, [
      { Id: "e1", Expression: expression },
    ]);

    // Then each minute is what CloudWatch documents.
    assertArrayEquals(values, expected);
  });

  it("answers an expression over an array with a series for each", async () => {
    // Given two metrics.
    // When both are doubled at once.
    const series = await evaluate(
      [[1, 2], [3]],
      [{ Id: "e1", Expression: "METRICS() * 2" }],
    );

    // Then there is a result for each.
    assertArrayEquals(series, [
      [2, 4],
      [6, undefined],
    ]);
  });

  it("reads one expression from another", async () => {
    // Given an expression built on two others, one of them used twice.
    const series = await evaluate(
      [[2]],
      [
        { Id: "total", Expression: "doubled + doubled + squared" },
        { Id: "doubled", Expression: "m1 * 2", ReturnData: false },
        { Id: "squared", Expression: "m1 ^ 2", ReturnData: false },
      ],
    );

    // Then the one that returns data is worked out from the rest.
    assertArrayEquals(series, [[12]]);
  });

  it("computes an expression that reads no metric at its own period", async () => {
    // Given two minutes and an expression over the clock alone.
    const [values] = await evaluate(
      [[1, 1]],
      [{ Id: "e1", Expression: "MINUTE(TIME_SERIES(1))", Period: 60 }],
    );

    // Then it has a value for each period of the window.
    assertArrayEquals(values, [0, 1]);
  });

  it("takes the population standard deviation", async () => {
    // Given a metric whose deviation is not a whole number.
    const [values] = await evaluate(
      [[1, 2, 4]],
      [{ Id: "e1", Expression: "m1 * 0 + STDDEV(m1)" }],
    );

    // Then it is the population standard deviation of 1, 2 and 4.
    assertNumberBetween(values?.at(0) ?? 0, 1.2472, 1.2473);
  });

  it("takes the lowest and highest of a very long series", async () => {
    // Given a window of 200,000 minutes, and a constant over all of them.
    const cloudWatch = new SimAws().cloudWatch();

    // When the constant's own extremes are read.
    const read = await cloudWatch.getMetricData(
      new GetMetricDataCommand({
        StartTime: start,
        EndTime: minute(200_000),
        MetricDataQueries: [
          { Id: "e1", Expression: "TIME_SERIES(3)", Period: 60 },
          {
            Id: "e2",
            Expression: "TIME_SERIES(MIN(e1) + MAX(e1))",
            Period: 60,
          },
        ],
      }),
    );

    // Then they are worked out over every minute.
    assertIdentical(read.MetricDataResults?.at(1)?.Values.at(-1), 6);
  });

  it("ignores the period of a metric METRICS leaves out", async () => {
    // Given a metric on a longer period than the one the expression reads.
    const [values] = await evaluate(
      [[7]],
      [
        { Id: "e1", Expression: 'SUM(METRICS("m1"))' },
        {
          Id: "slow",
          ReturnData: false,
          MetricStat: {
            Metric: { Namespace: "Orders", MetricName: "Slow" },
            Period: 300,
            Stat: "Sum",
          },
        },
      ],
    );

    // Then the expression is evaluated at the period of its own metric.
    assertArrayEquals(values, [7]);
  });
});
