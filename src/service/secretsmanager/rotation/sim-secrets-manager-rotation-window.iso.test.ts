import {
  CancelRotateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  PutSecretValueCommand,
  RotateSecretCommand,
  type RotationRulesType,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  nextRotationDate,
  rotatableSecretFactory,
  rotationCount,
  scheduledRotation,
} from "../../../../test/secretsmanager/rotation-fixture.js";

describe("The next rotation window of a simulated secret", () => {
  it.each<[string, RotationRulesType, string]>([
    [
      "days, to the end of the UTC day",
      { AutomaticallyAfterDays: 30 },
      "2026-04-09T23:59:59.000Z",
    ],
    [
      "days, to the end of its Duration",
      { AutomaticallyAfterDays: 30, Duration: "3h" },
      "2026-04-09T03:00:00.000Z",
    ],
    [
      "a rate in days",
      { ScheduleExpression: "rate(10 days)" },
      "2026-03-20T23:59:59.000Z",
    ],
    [
      "a rate in hours, for an hour",
      { ScheduleExpression: "rate(4 hours)" },
      "2026-03-10T14:00:00.000Z",
    ],
    [
      "a cron expression naming an hour",
      { ScheduleExpression: "cron(0 16 1,15 * ? *)" },
      "2026-03-15T23:59:59.000Z",
    ],
    [
      "a cron expression in hours",
      { ScheduleExpression: "cron(0 */8 * * ? *)" },
      "2026-03-10T17:00:00.000Z",
    ],
  ])("reports when the next window closes for %s", async (_, rules, closes) => {
    // Given a secret put on a schedule.
    const rotatable = await scheduledRotation(rules);

    // When its next rotation is asked for, then the answer is the latest the
    // rotation can happen.
    assertIdentical(await nextRotationDate(rotatable), closes);
  });

  it("reports a rate in days as AutomaticallyAfterDays too", async () => {
    // Given a secret on a rate in days.
    const { secretsManager } = await scheduledRotation({
      ScheduleExpression: "rate(10 days)",
    });

    // When it is described.
    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );

    // Then both forms are reported.
    assertIdentical(described.RotationRules?.AutomaticallyAfterDays, 10);
    assertIdentical(
      described.RotationRules.ScheduleExpression,
      "rate(10 days)",
    );
  });

  it("stops at a cancellation, and at a deletion", async () => {
    // Given two secrets on the same schedule.
    const cancelled = await scheduledRotation({ AutomaticallyAfterDays: 1 });
    const deleted = await scheduledRotation({ AutomaticallyAfterDays: 1 });

    // When one has its rotation cancelled and the other is scheduled for
    // deletion.
    await cancelled.secretsManager.cancelRotateSecret(
      new CancelRotateSecretCommand({ SecretId: "db/login" }),
    );
    await cancelled.secretsManager.putSecretValue(
      new PutSecretValueCommand({ SecretId: "db/login", SecretString: "new" }),
    );
    await deleted.secretsManager.deleteSecret(
      new DeleteSecretCommand({ SecretId: "db/login" }),
    );
    await cancelled.simAws.clock().advanceBy({ days: 40 });
    await deleted.simAws.clock().advanceBy({ days: 40 });

    // Then neither rotates again.
    assertArrayEquals(
      [rotationCount(cancelled), rotationCount(deleted)],
      [0, 0],
    );
  });

  it("has no next rotation for a secret with no rules", async () => {
    // Given a secret with a function and no rules.
    const rotatable = await rotatableSecretFactory.make();
    await rotatable.secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: rotatable.functionArn,
      }),
    );
    await rotatable.simAws.backgroundTasksComplete();

    // When its next rotation is asked for, then there is none.
    assertUndefined(await nextRotationDate(rotatable));
  });
});
