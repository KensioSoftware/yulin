import {
  PutMetricAlarmCommand,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";
import { faker } from "@faker-js/faker/locale/en";
import { assertIdentical, assertStringIncludes } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import type { SimCloudWatchAlarm } from "./alarm/sim-cloudwatch-alarm.js";

const startedAt = new Date("2026-08-16T09:00:00.000Z");
const treatments = ["missing", "ignore", "breaching", "notBreaching"] as const;

/**
 * An alarm's evaluation of five minutes, oldest first, written the way the AWS
 * guide writes them: `0` is in bounds, `X` breaches and `-` is missing.
 *
 * The alarm is created at the end of the fifth minute. Its first evaluation
 * sees all five and nothing else.
 */
async function evaluate(
  minutes: string,
  datapointsToAlarm: number,
  treatMissingData: string,
): Promise<SimCloudWatchAlarm | undefined> {
  const simAws = new SimAws();
  const cloudWatch = simAws.cloudWatch();
  const namespace = faker.string.uuid();
  const minute = 60_000;

  await simAws.clock().setTo(new Date(startedAt.getTime() + 4.5 * minute));
  await cloudWatch.putMetricData(
    new PutMetricDataCommand({
      Namespace: namespace,
      MetricData: [
        { MetricName: "Unrelated", Value: 1 },
        ...minutes.split("").flatMap((symbol, index) =>
          symbol === "-"
            ? []
            : {
                MetricName: "Failed",
                Value: symbol === "X" ? 10 : 0,
                Timestamp: new Date(startedAt.getTime() + index * minute),
              },
        ),
      ],
    }),
  );
  await cloudWatch.putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "OrdersFailing",
      Namespace: namespace,
      MetricName: "Failed",
      Statistic: "Sum",
      Period: 60,
      EvaluationPeriods: 3,
      DatapointsToAlarm: datapointsToAlarm,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      TreatMissingData: treatMissingData,
    }),
  );
  await simAws.clock().advanceBy({ seconds: 30 });

  return cloudWatch.findAlarm("OrdersFailing");
}

describe("SimCloudWatch alarm evaluation range", () => {
  // https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html
  // An alarm ignoring missing data keeps its state, which is
  // INSUFFICIENT_DATA for a new one.
  const kept = "INSUFFICIENT_DATA";

  it.each([
    [3, "0-X-X", ["OK", "OK", "OK", "OK"]],
    [3, "0----", ["OK", "OK", "OK", "OK"]],
    [3, "-----", ["INSUFFICIENT_DATA", kept, "ALARM", "OK"]],
    [3, "0XX-X", ["ALARM", "ALARM", "ALARM", "ALARM"]],
    [3, "--X--", ["ALARM", kept, "ALARM", "OK"]],
    [2, "0-X-X", ["ALARM", "ALARM", "ALARM", "ALARM"]],
    [2, "00X0X", ["ALARM", "ALARM", "ALARM", "ALARM"]],
    [2, "0-X--", ["OK", "OK", "ALARM", "OK"]],
    [2, "----0", ["OK", "OK", "ALARM", "OK"]],
    [2, "---X-", ["ALARM", kept, "ALARM", "OK"]],
  ])(
    "evaluates %i out of 3 over %s as AWS documents",
    async (datapointsToAlarm, minutes, expected) => {
      // Given five minutes of a metric.
      // When an alarm evaluates them under each treatment of missing data.
      const states = await Promise.all(
        treatments.map(async (treatment) => {
          const alarm = await evaluate(minutes, datapointsToAlarm, treatment);

          return alarm?.state;
        }),
      );

      // Then each comes to the state in the AWS table.
      assertIdentical(states.join(" "), expected.join(" "));
    },
  );

  it.each(["----X", "---X-"])(
    "holds back from ALARM on %s until the breach is old enough",
    async (minutes) => {
      // Given one breaching minute too recent to count for three.
      // When the alarm evaluates.
      const alarm = await evaluate(minutes, 3, "missing");

      // Then it does not fire, because the next datapoint may not breach.
      assertIdentical(alarm?.state, "OK");
    },
  );

  it("says which datapoints decided the state", async () => {
    // Given two breaching minutes of three.
    // When the alarm fires.
    const alarm = await evaluate("00X0X", 2, "missing");

    // Then its reason counts them the way CloudWatch words it.
    assertStringIncludes(
      alarm?.stateReason ?? "",
      "Threshold Crossed: 2 out of the last 3 datapoints [10.0 " +
        "(16/08/26 09:04:00), 10.0 (16/08/26 09:02:00)] were greater than " +
        "the threshold (5.0) (minimum 2 datapoints for OK -> ALARM " +
        "transition).",
    );
  });

  it("evaluates every minute whatever its period", async () => {
    // Given an alarm over five-minute periods, and a clock two minutes in.
    const simAws = new SimAws();
    const cloudWatch = simAws.cloudWatch();

    await simAws.clock().setTo(startedAt);
    await cloudWatch.putMetricAlarm(
      new PutMetricAlarmCommand({
        AlarmName: "OrdersFailing",
        Namespace: "Orders",
        MetricName: "Failed",
        Statistic: "Sum",
        Period: 300,
        EvaluationPeriods: 1,
        Threshold: 5,
        ComparisonOperator: "GreaterThanThreshold",
      }),
    );
    await simAws.clock().advanceBy({ seconds: 90 });

    // When a breaching value is published and the minute ends.
    await cloudWatch.putMetricData(
      new PutMetricDataCommand({
        Namespace: "Orders",
        MetricData: [{ MetricName: "Failed", Value: 10 }],
      }),
    );
    await simAws.clock().advanceBy({ seconds: 30 });

    // Then it fires on the minute, well before the five are up.
    const alarm = cloudWatch.findAlarm("OrdersFailing");

    assertIdentical(alarm?.state, "ALARM");
    assertIdentical(
      alarm.stateUpdatedAt.toISOString(),
      "2026-08-16T09:02:00.000Z",
    );
  });
});
