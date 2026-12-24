import {
  DescribeSecretCommand,
  GetSecretValueCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  followRotationProtocol,
  rotatableSecretFactory,
} from "../../../../test/secretsmanager/rotation-fixture.js";

describe("Configuring rotation without rotating", () => {
  it("only tests the function when RotateImmediately is off", async () => {
    // Given a function that reads the pending value it is asked to test.
    const tested: (string | undefined)[] = [];
    const rotatable = await rotatableSecretFactory.make({
      handler: async (event) => {
        const pending = await rotatable.secretsManager.getSecretValue(
          new GetSecretValueCommand({
            SecretId: event.SecretId,
            VersionId: event.ClientRequestToken,
            VersionStage: "AWSPENDING",
          }),
        );
        tested.push(pending.SecretString);
      },
    });
    const { simAws, secretsManager, secret, functionArn, events } = rotatable;

    // When rotation is configured without rotating.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotationRules: { AutomaticallyAfterDays: 30 },
        RotateImmediately: false,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then testSecret alone ran, against a copy of the current value.
    assertArrayEquals(
      events.map((event) => event.Step),
      ["testSecret"],
    );
    assertArrayEquals(tested, ["original"]);
    assertUndefined(secret.rotation?.lastFailure);

    // And the version it ran against is gone.
    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );
    assertTrue(described.RotationEnabled);
    assertUndefined(described.LastRotatedDate);
    assertArrayEquals(
      Object.values(described.VersionIdsToStages ?? {}).flat(),
      ["AWSCURRENT"],
    );
  });

  it("keeps the tested version once something makes it current", async () => {
    // Given a function that makes the version it is testing current.
    const rotatable = await rotatableSecretFactory.make({
      handler: async (event) =>
        followRotationProtocol(rotatable.simAws, {
          ...event,
          Step: "finishSecret",
        }),
    });
    const { simAws, secretsManager, functionArn } = rotatable;

    // When rotation is configured without rotating.
    const rotated = await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotateImmediately: false,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then that version is still there to read, with no rotation left open.
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.VersionId, rotated.VersionId);
    assertIdentical(read.SecretString, "original");
    assertArrayEquals(read.VersionStages ?? [], ["AWSCURRENT"]);
  });

  it("tests a secret that has no value yet", async () => {
    // Given a rotation function, and a secret with no versions.
    const { simAws, secretsManager, secret, functionArn, events } =
      await rotatableSecretFactory.make({ handler: () => undefined });
    assertNonNullable(secret.versions.current);
    secret.versions.remove(secret.versions.current);

    // When rotation is configured without rotating.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotateImmediately: false,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the function was still tested.
    assertArrayLength(events, 1);
  });
});
