import {
  DescribeAlarmsCommand,
  DescribeAlarmHistoryCommand,
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEmpty,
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
  SimCloudWatchResourceNotFound,
} from "./error/sim-cloudwatch.error.js";
import type { SimCloudWatch } from "./sim-cloudwatch.js";

/** A simulated CloudWatch with metric alarms, each yet to evaluate. */
async function withAlarms(
  ...alarmNames: readonly string[]
): Promise<SimCloudWatch> {
  const cloudWatch = new SimAws().cloudWatch();

  for (const AlarmName of alarmNames) {
    // oxlint-disable-next-line no-await-in-loop
    await cloudWatch.putMetricAlarm(
      new PutMetricAlarmCommand({
        AlarmName,
        Namespace: "Orders",
        MetricName: AlarmName,
        Statistic: "Sum",
        Period: 60,
        EvaluationPeriods: 1,
        Threshold: 5,
        ComparisonOperator: "GreaterThanThreshold",
      }),
    );
  }

  return cloudWatch;
}

async function put(
  cloudWatch: SimCloudWatch,
  AlarmName: string,
  AlarmRule: string,
): Promise<void> {
  await cloudWatch.putCompositeAlarm(
    new PutCompositeAlarmCommand({ AlarmName, AlarmRule }),
  );
}

async function set(
  cloudWatch: SimCloudWatch,
  AlarmName: string,
  StateValue: "ALARM" | "OK" | "INSUFFICIENT_DATA",
): Promise<void> {
  await cloudWatch.setAlarmState(
    new SetAlarmStateCommand({ AlarmName, StateValue, StateReason: "Forced" }),
  );
}

describe("SimCloudWatch composite alarms", () => {
  // Errors is in ALARM, Latency is OK and Traffic has yet to evaluate.
  it.each([
    ["ALARM(Errors)", "ALARM"],
    ['ALARM("Errors")', "ALARM"],
    ["ALARM(Latency)", "OK"],
    ["OK(Latency)", "ALARM"],
    ["INSUFFICIENT_DATA(Traffic)", "ALARM"],
    ["ALARM(Errors) AND ALARM(Latency)", "OK"],
    ["ALARM(Errors) OR ALARM(Latency)", "ALARM"],
    ["ALARM(Errors) AND NOT ALARM(Latency)", "ALARM"],
    ["NOT (ALARM(Errors) OR ALARM(Latency))", "OK"],
    ["ALARM(Latency) AND ALARM(Latency) OR ALARM(Errors)", "ALARM"],
    ["ALARM(Errors) AND FALSE", "OK"],
    ["ALARM(Latency) OR TRUE", "ALARM"],
    ["AT_LEAST(2, ALARM, (Errors, Latency, Traffic))", "OK"],
    ["AT_LEAST(1, ALARM, (Errors, Latency, Traffic))", "ALARM"],
    ["AT_LEAST(2, NOT ALARM, (Errors, Latency, Traffic))", "ALARM"],
    ["AT_LEAST(50%, OK, (Errors, Latency))", "ALARM"],
  ])("holds %s to be %s", async (rule, expected) => {
    // Given an alarm in each state.
    const cloudWatch = await withAlarms("Errors", "Latency", "Traffic");

    await set(cloudWatch, "Errors", "ALARM");
    await set(cloudWatch, "Latency", "OK");

    // When a composite alarm is created over them.
    await put(cloudWatch, "Checkout", rule);

    // Then it is evaluated there and then.
    const alarm = cloudWatch.findCompositeAlarm("Checkout");

    assertIdentical(alarm?.state, expected);
    assertStringIncludes(alarm.stateReason, "was created");
  });

  it("follows its children, through another composite alarm", async () => {
    // Given a composite alarm over another over a metric alarm.
    const cloudWatch = await withAlarms("Errors", "Latency");

    await put(cloudWatch, "Checkout", "ALARM(Errors) OR ALARM(Latency)");
    await put(cloudWatch, "Shop", "ALARM(Checkout)");

    // When the metric alarm fires.
    await set(cloudWatch, "Errors", "ALARM");

    // Then both follow it, each naming the alarm that moved it.
    const checkout = cloudWatch.findCompositeAlarm("Checkout");
    const shop = cloudWatch.findCompositeAlarm("Shop");

    assertIdentical(checkout?.state, "ALARM");
    assertStringIncludes(checkout.stateReason, ":alarm:Errors transitioned");
    assertIdentical(shop?.state, "ALARM");
    assertStringIncludes(shop.stateReason, ":alarm:Checkout transitioned");
  });

  it("re-evaluates when its rule changes", async () => {
    // Given a composite alarm that is OK.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "Checkout", "ALARM(Errors)");

    // When it is given a rule that holds.
    await put(cloudWatch, "Checkout", "NOT ALARM(Errors)");

    // Then it moves, and keeps its history.
    const alarm = cloudWatch.findCompositeAlarm("Checkout");

    assertIdentical(alarm?.state, "ALARM");
    assertStringIncludes(alarm.stateReason, "was updated");
    assertArrayLength(alarm.history.all, 2);
  });

  it("names an alarm by its ARN", async () => {
    // Given a rule naming its child by ARN.
    const cloudWatch = await withAlarms("Errors");
    const arn = String(cloudWatch.findAlarm("Errors")?.arn);

    // When the child fires.
    await put(cloudWatch, "Checkout", `ALARM("${arn}")`);
    await set(cloudWatch, "Errors", "ALARM");

    // Then the composite alarm fires with it.
    assertIdentical(cloudWatch.findCompositeAlarm("Checkout")?.state, "ALARM");
  });

  it("evaluates many layers of alarms sharing their children", async () => {
    // Given thirty layers, where each alarm watches both of the layer below.
    const cloudWatch = await withAlarms("Left0", "Right0");

    for (let layer = 1; layer <= 30; layer += 1) {
      const below = layer - 1;
      const rule = `ALARM(Left${below}) OR ALARM(Right${below})`;

      // oxlint-disable-next-line no-await-in-loop
      await put(cloudWatch, `Left${layer}`, rule);
      // oxlint-disable-next-line no-await-in-loop
      await put(cloudWatch, `Right${layer}`, rule);
    }

    // When an alarm at the bottom fires.
    await set(cloudWatch, "Left0", "ALARM");

    // Then it reaches the top.
    assertIdentical(cloudWatch.findCompositeAlarm("Left30")?.state, "ALARM");
  });

  it("stops evaluating alarms that depend on each other", async () => {
    // Given two composite alarms, the first redefined to watch the second.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "First", "ALARM(Errors)");
    await put(cloudWatch, "Second", "ALARM(First)");
    await put(cloudWatch, "First", "ALARM(Errors) OR ALARM(Second)");

    // When the metric alarm fires.
    await set(cloudWatch, "Errors", "ALARM");

    // Then neither moves until the cycle is broken.
    assertIdentical(cloudWatch.findCompositeAlarm("First")?.state, "OK");

    await put(cloudWatch, "First", "ALARM(Errors)");

    assertIdentical(cloudWatch.findCompositeAlarm("Second")?.state, "ALARM");
  });

  it("describes composite alarms only where they are asked for", async () => {
    // Given an alarm of each type.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "Checkout", "ALARM(Errors)");

    // When alarms are described without a type, and then as composite alarms.
    const plain = await cloudWatch.describeAlarms(
      new DescribeAlarmsCommand({}),
    );
    const composite = await cloudWatch.describeAlarms(
      new DescribeAlarmsCommand({ AlarmTypes: ["CompositeAlarm"] }),
    );

    // Then the first has the metric alarm and the second the composite alarm.
    assertArrayEmpty(plain.CompositeAlarms ?? []);
    assertIdentical(plain.MetricAlarms?.at(0)?.AlarmName, "Errors");
    assertArrayEmpty(composite.MetricAlarms ?? []);
    assertIdentical(
      composite.CompositeAlarms?.at(0)?.AlarmRule,
      "ALARM(Errors)",
    );
  });

  it("lists an alarm's children and parents", async () => {
    // Given a composite alarm over two metric alarms.
    const cloudWatch = await withAlarms("Errors", "Latency", "Traffic");

    await put(cloudWatch, "Checkout", "ALARM(Errors) OR ALARM(Latency)");

    // When each side is asked for the other.
    const children = await cloudWatch.describeAlarms(
      new DescribeAlarmsCommand({ ChildrenOfAlarmName: "Checkout" }),
    );
    const childless = await cloudWatch.describeAlarms(
      new DescribeAlarmsCommand({ ChildrenOfAlarmName: "Errors" }),
    );
    const parents = await cloudWatch.describeAlarms(
      new DescribeAlarmsCommand({ ParentsOfAlarmName: "Errors" }),
    );

    // Then a child has its state, and a parent only its name and ARN.
    assertArrayEquals(
      children.MetricAlarms?.map((alarm) => alarm.AlarmName),
      ["Errors", "Latency"],
    );
    assertIdentical(
      children.MetricAlarms.at(0)?.StateValue,
      "INSUFFICIENT_DATA",
    );
    assertArrayEmpty(childless.MetricAlarms ?? []);
    assertIdentical(parents.CompositeAlarms?.at(0)?.AlarmName, "Checkout");
    assertUndefined(parents.CompositeAlarms.at(0)?.StateValue);
  });

  it("refuses a relation asked for with anything else", async () => {
    // Given an alarm.
    const cloudWatch = await withAlarms("Errors");

    // When its parents are asked for with a filter, with its children, and
    // for a name that is not there.
    const filtered = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.describeAlarms(
          new DescribeAlarmsCommand({
            ParentsOfAlarmName: "Errors",
            StateValue: "ALARM",
          }),
        ),
    );
    const both = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.describeAlarms(
          new DescribeAlarmsCommand({
            ParentsOfAlarmName: "Errors",
            ChildrenOfAlarmName: "Errors",
          }),
        ),
    );
    const missing = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.describeAlarms(
          new DescribeAlarmsCommand({ ParentsOfAlarmName: "Missing" }),
        ),
    );
    const names = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.describeAlarms(
          new DescribeAlarmsCommand({
            AlarmNames: ["Errors"],
            AlarmNamePrefix: "Err",
          }),
        ),
    );

    // Then each is refused.
    assertInstanceOf(
      filtered,
      SimCloudWatchInvalidParameterCombinationException,
    );
    assertInstanceOf(both, SimCloudWatchInvalidParameterCombinationException);
    assertInstanceOf(missing, SimCloudWatchResourceNotFound);
    assertInstanceOf(names, SimCloudWatchInvalidParameterCombinationException);
  });

  it("catches up the alarms a cycle had stopped once it is broken", async () => {
    // Given a cycle of two composite alarms, and one more over them, put
    // together while every alarm was OK.
    const cloudWatch = await withAlarms("Errors");

    await set(cloudWatch, "Errors", "OK");
    await put(cloudWatch, "First", "FALSE");
    await put(cloudWatch, "Second", "ALARM(First) OR ALARM(Errors)");
    await put(cloudWatch, "Third", "ALARM(Second)");
    await put(cloudWatch, "First", "ALARM(Second)");

    // When a metric alarm fires, and the cycle is then broken by a rule that
    // leaves the alarm it is given to in the state it was in.
    await set(cloudWatch, "Errors", "ALARM");

    const stopped = cloudWatch.findCompositeAlarm("Second")?.state;

    await put(cloudWatch, "First", "FALSE");

    // Then the alarms above it read what they had missed.
    assertIdentical(stopped, "OK");
    assertIdentical(cloudWatch.findCompositeAlarm("First")?.state, "OK");
    assertIdentical(cloudWatch.findCompositeAlarm("Second")?.state, "ALARM");
    assertIdentical(cloudWatch.findCompositeAlarm("Third")?.state, "ALARM");
  });

  it("keeps history for a composite alarm, asked for by type", async () => {
    // Given a composite alarm that has moved once.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "Checkout", "ALARM(Errors)");

    // When its history is read.
    const { AlarmHistoryItems } = await cloudWatch.describeAlarmHistory(
      new DescribeAlarmHistoryCommand({
        AlarmName: "Checkout",
        AlarmTypes: ["CompositeAlarm"],
      }),
    );

    // Then the item says which type it is, and which alarms it read.
    assertIdentical(AlarmHistoryItems?.at(0)?.AlarmType, "CompositeAlarm");
    assertStringIncludes(
      AlarmHistoryItems.at(0)?.HistoryData ?? "",
      "triggeringAlarms",
    );
  });
});
