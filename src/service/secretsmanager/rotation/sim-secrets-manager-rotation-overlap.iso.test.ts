import {
  GetSecretValueCommand,
  RotateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  followRotationProtocol,
  rotatableSecretFactory,
} from "../../../../test/secretsmanager/rotation-fixture.js";
import { SimSecretsManagerInvalidRequestException } from "../error/sim-secrets-manager.error.js";
import { SimSecretsManagerRotation } from "./sim-secrets-manager-rotation.js";

describe("Overlapping rotations of a simulated secret", () => {
  it("refuses a rotation while the function of another is running", async () => {
    // Given a function that asks for another rotation after making its version
    // current.
    const refusals: Error[] = [];
    const rotatable = await rotatableSecretFactory.make({
      handler: async (event) => {
        await followRotationProtocol(rotatable.simAws, event);

        if (event.Step === "finishSecret") {
          refusals.push(
            await assertThrowsErrorAsync(async () =>
              rotatable.secretsManager.rotateSecret(
                new RotateSecretCommand({ SecretId: event.SecretId }),
                { caller: rotatable.simAws.account().rootPrincipal },
              ),
            ),
          );
        }
      },
    });
    const { simAws, secretsManager, secret, functionArn, events } = rotatable;

    // When the secret is rotated.
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the second request was refused, and the first rotation finished.
    assertArrayLength(refusals, 1);
    assertInstanceOf(refusals[0], SimSecretsManagerInvalidRequestException);
    assertArrayLength(events, 4);
    assertUndefined(secret.rotation?.lastFailure);
  });

  it("skips a scheduled rotation while the function is running", async () => {
    // Given a scheduled secret whose function is still running after making
    // its version current.
    const { simAws, secretsManager, secret, functionArn } =
      await rotatableSecretFactory.make();
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
        RotationRules: { ScheduleExpression: "rate(1 day)" },
      }),
    );
    await simAws.backgroundTasksComplete();
    const { rotation, versions } = secret;
    assertInstanceOf(rotation, SimSecretsManagerRotation);
    assertNonNullable(versions.current);
    rotation.run = { versionId: versions.current.versionId };

    // When the next window opens.
    await simAws.clock().advanceBy({ days: 1 });

    // Then no version was made for a rotation that did not start.
    assertArrayLength(versions.all, 2);
  });

  it.each([true, false])(
    "refuses a token naming the current version, rotating: %s",
    async (rotateImmediately) => {
      // Given a secret with a value.
      const { simAws, secretsManager, secret, functionArn } =
        await rotatableSecretFactory.make();

      // When it is rotated with the id of its current version as the token.
      const error = await assertThrowsErrorAsync(async () =>
        secretsManager.rotateSecret(
          new RotateSecretCommand({
            SecretId: "db/login",
            RotationLambdaARN: functionArn,
            ClientRequestToken: secret.versions.current?.versionId,
            RotateImmediately: rotateImmediately,
          }),
        ),
      );
      await simAws.backgroundTasksComplete();

      // Then the request is refused, and the value is untouched.
      assertInstanceOf(error, SimSecretsManagerInvalidRequestException);
      assertStringIncludes(error.message, "already names a version");
      const read = await secretsManager.getSecretValue(
        new GetSecretValueCommand({ SecretId: "db/login" }),
      );
      assertIdentical(read.SecretString, "original");
    },
  );
});
