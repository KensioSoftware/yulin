import {
  CreateSecretCommand,
  PutSecretValueCommand,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";
import { assertIdentical, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";

describe("The staging label quota of a simulated secret", () => {
  it("holds a secret to twenty labels, and lets them move", async () => {
    // Given a secret whose two versions have twenty labels between them.
    const secretsManager = new SimAws().secretsManager();
    const { VersionId: first } = await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login", SecretString: "one" }),
    );
    const labels = Array.from({ length: 18 }, (_, index) =>
      String(index).padStart(256, "x"),
    );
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
});
