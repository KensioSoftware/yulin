import {
  CancelRotateSecretCommand,
  DescribeSecretCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { rotatableSecretFactory } from "../../../../test/secretsmanager/rotation-fixture.js";

describe("Cancelling a simulated rotation", () => {
  it("stops the steps that have not run", async () => {
    // Given a function that cancels its own rotation on the first step.
    const rotatable = await rotatableSecretFactory.make({
      onStep: async (event) => {
        await rotatable.secretsManager.cancelRotateSecret(
          new CancelRotateSecretCommand({ SecretId: event.SecretId }),
        );
      },
    });
    const { simAws, secretsManager, secret, functionArn, events } = rotatable;

    // When the secret is rotated.
    const rotated = await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotationRules: { AutomaticallyAfterDays: 7 },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then no step followed, and AWSPENDING was left behind.
    assertArrayLength(events, 1);
    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );
    assertArrayEquals(
      described.VersionIdsToStages?.[rotated.VersionId ?? ""] ?? [],
      ["AWSPENDING"],
    );

    // And the configuration is kept with rotation off.
    assertFalse(described.RotationEnabled);
    assertIdentical(described.RotationLambdaARN, functionArn);
    assertObjectEquals(described.RotationRules, {
      AutomaticallyAfterDays: 7,
      Duration: undefined,
      ScheduleExpression: undefined,
    });
    assertUndefined(described.NextRotationDate);
    assertUndefined(secret.rotation?.run);
  });

  it("names the version of the rotation it stopped", async () => {
    // Given a rotation that has been asked for and has not started.
    const { secretsManager, functionArn, simAws, events } =
      await rotatableSecretFactory.make();
    const rotated = await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );

    // When it is cancelled.
    const cancelled = await secretsManager.cancelRotateSecret(
      new CancelRotateSecretCommand({ SecretId: "db/login" }),
    );
    await simAws.backgroundTasksComplete();

    // Then the answer names that version, and the function never ran.
    assertIdentical(cancelled.VersionId, rotated.VersionId);
    assertArrayEmpty(events);
  });

  it("accepts a secret that was never configured to rotate", async () => {
    // Given a secret with no rotation.
    const { secretsManager, secret } = await rotatableSecretFactory.make();

    // When its rotation is cancelled.
    const cancelled = await secretsManager.cancelRotateSecret(
      new CancelRotateSecretCommand({ SecretId: "db/login" }),
    );

    // Then there was nothing to stop.
    assertIdentical(cancelled.ARN, secret.arn.value);
    assertUndefined(cancelled.VersionId);
  });
});
