import {
  CreateSecretCommand,
  PutSecretValueCommand,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";
import { assertIdentical, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";

function customLabels(count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    String(index).padStart(256, "x"),
  );
}

describe("The staging label quota of a simulated secret", () => {
  it("holds a secret to twenty labels, and lets them move", async () => {
    // Given a secret whose two versions have twenty labels between them.
    const secretsManager = new SimAws().secretsManager();
    const { VersionId: first } = await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login", SecretString: "one" }),
    );
    const labels = customLabels(18);
    const { VersionId: second } = await secretsManager.putSecretValue(
      new PutSecretValueCommand({
        SecretId: "db/login",
        SecretString: "two",
        VersionStages: ["AWSCURRENT", ...labels],
      }),
    );

    // When one of them moves, then it is accepted.
    await secretsManager.updateSecretVersionStage(
      new UpdateSecretVersionStageCommand({
        SecretId: "db/login",
        VersionStage: labels[0],
        RemoveFromVersionId: second,
        MoveToVersionId: first,
      }),
    );

    // And when another label is attached or written, then it is refused.
    const attached = await assertThrowsErrorAsync(async () =>
      secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId: "db/login",
          VersionStage: "extra",
          MoveToVersionId: first,
        }),
      ),
    );
    const written = await assertThrowsErrorAsync(async () =>
      secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId: "db/login",
          SecretString: "three",
          VersionStages: ["extra"],
        }),
      ),
    );
    assertIdentical(attached.name, "LimitExceededException");
    assertIdentical(written.name, "LimitExceededException");
  });
  it("counts the AWSCURRENT a first version is given", async () => {
    // Given an empty secret.
    const secretsManager = new SimAws().secretsManager();
    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login" }),
    );

    // When its first value is written under twenty other labels.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId: "db/login",
          SecretString: "one",
          VersionStages: customLabels(20),
        }),
      ),
    );

    // Then AWSCURRENT would be the twenty-first.
    assertIdentical(error.name, "LimitExceededException");
  });

  it("counts the AWSPREVIOUS that moving AWSCURRENT leaves behind", async () => {
    // Given a secret with twenty labels, and no AWSPREVIOUS among them.
    const secretsManager = new SimAws().secretsManager();
    const { VersionId: first } = await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login", SecretString: "one" }),
    );
    const { VersionId: second } = await secretsManager.putSecretValue(
      new PutSecretValueCommand({
        SecretId: "db/login",
        SecretString: "two",
        VersionStages: customLabels(19),
      }),
    );
    const makeCurrent = async (versionId?: string): Promise<unknown> =>
      secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId: "db/login",
          VersionStage: "AWSCURRENT",
          RemoveFromVersionId: first,
          MoveToVersionId: versionId,
        }),
      );

    // When AWSCURRENT moves to the other version, then it is refused.
    const error = await assertThrowsErrorAsync(async () => makeCurrent(second));
    assertIdentical(error.name, "LimitExceededException");

    // And when it moves to the version that has it, then nothing is added.
    await makeCurrent(first);
    const secret = secretsManager.findSecret("db/login");
    assertIdentical(secret?.versions.current?.versionId, first);
  });
});
