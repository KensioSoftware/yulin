import {
  DeleteAlarmsCommand,
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
} from "@aws-sdk/client-cloudwatch";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchUnsimulatedInputException,
  SimCloudWatchValidationError,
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

describe("SimCloudWatch composite alarm refusals", () => {
  it("keeps an alarm a composite alarm depends on from being deleted", async () => {
    // Given a composite alarm over a metric alarm.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "Checkout", "ALARM(Errors)");

    // When the child is deleted alone, and then with its parent.
    const error = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.deleteAlarms(
          new DeleteAlarmsCommand({ AlarmNames: ["Errors"] }),
        ),
    );
    const survived = cloudWatch.findAlarm("Errors");

    await cloudWatch.deleteAlarms(
      new DeleteAlarmsCommand({ AlarmNames: ["Checkout", "Errors"] }),
    );

    // Then the first is refused and the second goes through.
    assertInstanceOf(error, SimCloudWatchValidationError);
    assertStringIncludes(error.message, "Checkout");
    assertIdentical(survived?.name, "Errors");
    assertArrayEmpty(cloudWatch.allAlarms());
    assertUndefined(cloudWatch.findCompositeAlarm("Checkout"));
  });

  it("refuses to delete two composite alarms at once", async () => {
    // Given two composite alarms.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "First", "ALARM(Errors)");
    await put(cloudWatch, "Second", "OK(Errors)");

    // When both are deleted in one request.
    const error = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.deleteAlarms(
          new DeleteAlarmsCommand({ AlarmNames: ["First", "Second"] }),
        ),
    );

    // Then it is refused, as on real CloudWatch.
    assertInstanceOf(error, SimCloudWatchValidationError);
  });

  it("refuses a name an alarm of the other type has", async () => {
    // Given an alarm of each type.
    const cloudWatch = await withAlarms("Errors");

    await put(cloudWatch, "Checkout", "ALARM(Errors)");

    // When each name is used for the other type.
    const composite = await assertThrowsErrorAsync(async () => {
      await put(cloudWatch, "Errors", "TRUE");
    });
    const metric = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.putMetricAlarm(
          new PutMetricAlarmCommand({
            AlarmName: "Checkout",
            Namespace: "Orders",
            MetricName: "Failed",
            Statistic: "Sum",
            Period: 60,
            EvaluationPeriods: 1,
            Threshold: 5,
            ComparisonOperator: "GreaterThanThreshold",
          }),
        ),
    );

    // Then both are refused.
    assertInstanceOf(composite, SimCloudWatchValidationError);
    assertInstanceOf(metric, SimCloudWatchValidationError);
  });

  it("refuses a rule naming an alarm that is not there", async () => {
    // Given no alarms.
    const cloudWatch = await withAlarms();

    // When a rule names one.
    const error = await assertThrowsErrorAsync(async () => {
      await put(cloudWatch, "Checkout", "ALARM(Missing)");
    });

    // Then it is refused by the name that is missing.
    assertInstanceOf(error, SimCloudWatchValidationError);
    assertStringIncludes(error.message, "Missing");
  });

  it.each([
    ["ALARM(Errors", "out of place"],
    ["ALARM(Errors) ALARM(Errors)", "out of place"],
    ["ALARM(Errors) AND", "out of place"],
    ["AND", "out of place"],
    ["Errors", "out of place"],
    ['ALARM("Errors)', "cannot be read"],
    ["AT_LEAST(x, ALARM, (Errors))", "AT_LEAST takes"],
    ["AT_LEAST(1, BROKEN, (Errors))", "out of place"],
    ["", "AlarmRule"],
    [`ALARM(${"x".repeat(10_240)})`, "10240"],
    ["ALARM(arn:aws:cloudwatch:eu-west-2:888888888888:alarm:Errors)", "own"],
    [
      Array.from({ length: 101 }, (_, index) => `ALARM(a${index})`).join(
        " OR ",
      ),
      "100",
    ],
  ])("refuses the rule %s", async (rule, because) => {
    // Given an alarm.
    const cloudWatch = await withAlarms("Errors");

    // When a rule CloudWatch would refuse is put.
    const error = await assertThrowsErrorAsync(async () => {
      await put(cloudWatch, "Checkout", rule);
    });

    // Then it is refused, and there is no composite alarm.
    assertStringIncludes(error.message, because);
    assertUndefined(cloudWatch.findCompositeAlarm("Checkout"));
  });

  it("refuses a suppressor and too long a description", async () => {
    // Given an alarm.
    const cloudWatch = await withAlarms("Errors");

    // When a composite alarm asks for its actions to be suppressed, and one
    // describes itself at length.
    const suppressor = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.putCompositeAlarm(
          new PutCompositeAlarmCommand({
            AlarmName: "Checkout",
            AlarmRule: "ALARM(Errors)",
            ActionsSuppressor: "Errors",
          }),
        ),
    );
    const description = await assertThrowsErrorAsync(
      async () =>
        await cloudWatch.putCompositeAlarm(
          new PutCompositeAlarmCommand({
            AlarmName: "Checkout",
            AlarmRule: "ALARM(Errors)",
            AlarmDescription: faker.string.alpha(1025),
          }),
        ),
    );

    // Then both are refused.
    assertInstanceOf(suppressor, SimCloudWatchUnsimulatedInputException);
    assertInstanceOf(description, SimCloudWatchInvalidParameterValueException);
  });
});
