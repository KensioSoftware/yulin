import {
  DescribeSecretCommand,
  GetSecretValueCommand,
  ListSecretVersionIdsCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringMatches,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { rotatableSecretFactory } from "../../../../test/secretsmanager/rotation-fixture.js";
import { SimSecretsManagerResourceNotFoundException } from "../error/sim-secrets-manager.error.js";

describe("Rotating a simulated secret", () => {
  it("invokes the function for each step and moves AWSCURRENT", async () => {
    // Given a secret with a function that follows the rotation protocol.
    const { simAws, secretsManager, secret, functionArn, events } =
      await rotatableSecretFactory.make();

    // When the secret is rotated and the rotation finishes.
    const rotated = await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotationRules: { AutomaticallyAfterDays: 30 },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the function saw the four steps in order, each naming the secret
    // and the version being made.
    assertNonNullable(rotated.VersionId);
    assertArrayEquals(
      events.map((event) => event.Step),
      ["createSecret", "setSecret", "testSecret", "finishSecret"],
    );
    for (const event of events) {
      assertIdentical(event.SecretId, secret.arn.value);
      assertIdentical(event.ClientRequestToken, rotated.VersionId);
      assertStringMatches(event.RotationToken, /^[\da-z-]{36}$/u);
    }

    // And readers get the new value.
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.VersionId, rotated.VersionId);
    assertIdentical(read.SecretString, `rotated-${rotated.VersionId}`);

    // And the old value is one label away.
    const previous = await secretsManager.getSecretValue(
      new GetSecretValueCommand({
        SecretId: "db/login",
        VersionStage: "AWSPREVIOUS",
      }),
    );
    assertIdentical(previous.SecretString, "original");
  });

  it("answers before the function has run", async () => {
    // Given a secret with a rotation function.
    const { simAws, secretsManager, functionArn, events } =
      await rotatableSecretFactory.make();

    // When the secret is rotated, and read straight away.
    const rotated = await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );

    // Then the old value is still current, and the new version has a label and
    // no value.
    assertArrayEmpty(events);
    assertIdentical(read.SecretString, "original");

    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );
    assertArrayEquals(
      described.VersionIdsToStages?.[rotated.VersionId ?? ""] ?? [],
      ["AWSPENDING"],
    );
    const listed = await secretsManager.listSecretVersionIds(
      new ListSecretVersionIdsCommand({ SecretId: "db/login" }),
    );
    assertArrayLength(listed.Versions ?? [], 1);

    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.getSecretValue(
        new GetSecretValueCommand({
          SecretId: "db/login",
          VersionStage: "AWSPENDING",
        }),
      ),
    );
    assertInstanceOf(error, SimSecretsManagerResourceNotFoundException);

    await simAws.backgroundTasksComplete();
    assertArrayLength(events, 4);
  });

  it("uses the request token as the new version's id", async () => {
    // Given a secret with a rotation function.
    const { simAws, secretsManager, functionArn } =
      await rotatableSecretFactory.make();

    // When a rotation carries a token.
    const token = "0f6a4a1e-6a0c-4f0b-9a3e-3f1f8f6f0b11";
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        ClientRequestToken: token,
        RotationLambdaARN: functionArn,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the rotated value is the version of that id.
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login", VersionId: token }),
    );
    assertArrayEquals(read.VersionStages ?? [], ["AWSPENDING", "AWSCURRENT"]);
  });
});
