import {
  DescribeSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  nextRotationDate,
  rotationCount,
  scheduledRotation,
} from "../../../../test/secretsmanager/rotation-fixture.js";

describe("Rotating a simulated secret on a schedule", () => {
  it("rotates as each window opens", async () => {
    // Given a secret that rotates every ten days.
    const rotatable = await scheduledRotation({
      ScheduleExpression: "rate(10 days)",
    });
    const { simAws, secretsManager } = rotatable;

    // When simulated time stops just short of the first window.
    await simAws.clock().setTo(new Date("2026-03-19T23:59:00Z"));

    // Then nothing has rotated.
    assertIdentical(rotationCount(rotatable), 0);

    // When it reaches the window, then the secret rotates.
    await simAws.clock().setTo(new Date("2026-03-20T00:00:00Z"));
    assertIdentical(rotationCount(rotatable), 1);
    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );
    assertIdentical(
      described.LastRotatedDate?.toISOString(),
      "2026-03-20T00:00:00.000Z",
    );

    // And it goes on to rotate in the windows after.
    await simAws.clock().advanceBy({ days: 20 });
    assertIdentical(rotationCount(rotatable), 3);
  });

  it("puts AutomaticallyAfterDays back when the value changes", async () => {
    // Given a secret that rotates thirty days after its last change.
    const rotatable = await scheduledRotation({ AutomaticallyAfterDays: 30 });
    const { simAws, secretsManager } = rotatable;

    // When the value is written twenty days in.
    await simAws.clock().advanceBy({ days: 20 });
    await secretsManager.putSecretValue(
      new PutSecretValueCommand({ SecretId: "db/login", SecretString: "new" }),
    );

    // Then the thirty days count from there, and the first window passes.
    assertIdentical(
      await nextRotationDate(rotatable),
      "2026-04-29T23:59:59.000Z",
    );
    await simAws.clock().advanceBy({ days: 15 });
    assertIdentical(rotationCount(rotatable), 0);
    await simAws.clock().advanceBy({ days: 15 });
    assertIdentical(rotationCount(rotatable), 1);
  });

  it("goes back to an unfinished rotation in the next window", async () => {
    // Given a function that fails until it is mended.
    let broken = true;
    const rotatable = await scheduledRotation(
      { AutomaticallyAfterDays: 1 },
      () => {
        if (broken) {
          throw new Error("database is down");
        }
      },
    );
    const { simAws, secretsManager, secret } = rotatable;
    await simAws.clock().advanceBy({ days: 1 });
    assertNonNullable(secret.rotation?.lastFailure);

    // When it works again by the next window.
    broken = false;
    await simAws.clock().advanceBy({ days: 1 });

    // Then the same version is finished, and the failure is cleared.
    const attempts = rotatable.events.slice(1);
    assertArrayLength(
      [...new Set(attempts.map((event) => event.ClientRequestToken))],
      1,
    );
    assertUndefined(secret.rotation.lastFailure);
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.VersionId, attempts[0]?.ClientRequestToken);
  });

  it("keeps the function and rules a later rotation leaves out", async () => {
    // Given a secret on a schedule.
    const rotatable = await scheduledRotation({
      ScheduleExpression: "rate(10 days)",
    });
    const { simAws, secretsManager } = rotatable;

    // When it is rotated by hand, naming only the secret.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({ SecretId: "db/login" }),
    );
    await simAws.backgroundTasksComplete();

    // Then it rotated with the same function, and is still on its schedule.
    assertIdentical(rotationCount(rotatable), 1);
    assertIdentical(
      await nextRotationDate(rotatable),
      "2026-03-20T23:59:59.000Z",
    );
  });
});
