import {
  GetSecretValueCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { rotatableSecretFactory } from "../../../../test/secretsmanager/rotation-fixture.js";
import { SimSecretsManagerInvalidRequestException } from "../error/sim-secrets-manager.error.js";

describe("Failing to rotate a simulated secret", () => {
  it("stops at a failing step and records why", async () => {
    // Given a function that fails its third step.
    const { simAws, secretsManager, secret, functionArn, events } =
      await rotatableSecretFactory.make({
        onStep: (event) => {
          if (event.Step === "testSecret") {
            throw new Error("login refused");
          }
        },
      });

    // When the secret is rotated.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the last step never ran and the old value is still current.
    assertArrayLength(events, 3);
    assertStringIncludes(
      secret.rotation?.lastFailure?.message ?? "",
      "login refused",
    );
    assertUndefined(secret.rotation?.lastRotatedDate);
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.SecretString, "original");

    // And another rotation is refused while AWSPENDING is where it was left.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({ SecretId: "db/login" }),
      ),
    );
    assertInstanceOf(error, SimSecretsManagerInvalidRequestException);
    assertStringIncludes(error.message, "previous rotation isn't complete");
  });

  it("fails a rotation whose function never moves AWSCURRENT", async () => {
    // Given a function that does nothing, which is what a handler that ignores
    // the step it was given amounts to.
    const { simAws, secretsManager, secret, functionArn, events } =
      await rotatableSecretFactory.make({ handler: () => undefined });

    // When the secret is rotated.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then all four steps ran and the rotation still counts as failed.
    assertArrayLength(events, 4);
    assertStringIncludes(
      secret.rotation?.lastFailure?.message ?? "",
      "without moving AWSCURRENT",
    );
  });
});
