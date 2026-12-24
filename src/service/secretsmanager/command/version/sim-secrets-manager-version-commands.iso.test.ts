import {
  CreateSecretCommand,
  GetSecretValueCommand,
  ListSecretVersionIdsCommand,
  PutSecretValueCommand,
  UpdateSecretVersionStageCommand,
  type UpdateSecretVersionStageCommandInput,
} from "@aws-sdk/client-secrets-manager";
import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSecretsManagerError } from "../../error/sim-secrets-manager.error.js";
import { SimSecretsManagerSecretVersion } from "../../secret/sim-secrets-manager-secret-version.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const third = "33333333-3333-4333-8333-333333333333";

/**
 * A secret whose three versions are, oldest first, deprecated, previous and
 * current.
 */
async function versionedSecret(): Promise<SimSecretsManager> {
  const simAws = new SimAws({
    clock: new SimFixedClock(new Date("2026-03-10T09:30:00Z")),
  });
  const secretsManager = simAws.secretsManager();
  await secretsManager.createSecret(
    new CreateSecretCommand({
      Name: "db/login",
      ClientRequestToken: first,
      SecretString: "one",
    }),
  );

  for (const [token, value] of [
    [second, "two"],
    [third, "three"],
  ]) {
    // oxlint-disable-next-line no-await-in-loop -- the order is the point
    await secretsManager.putSecretValue(
      new PutSecretValueCommand({
        SecretId: "db/login",
        ClientRequestToken: token,
        SecretString: value,
      }),
    );
  }

  return secretsManager;
}

async function valueAt(
  secretsManager: SimSecretsManager,
  stage: string,
): Promise<string | undefined> {
  const read = await secretsManager.getSecretValue(
    new GetSecretValueCommand({ SecretId: "db/login", VersionStage: stage }),
  );

  return read.SecretString;
}

describe("Secrets Manager UpdateSecretVersionStage", () => {
  it("rolls a secret back to its previous value", async () => {
    // Given a secret with a current and a previous version.
    const secretsManager = await versionedSecret();

    // When AWSCURRENT is moved back.
    await secretsManager.updateSecretVersionStage(
      new UpdateSecretVersionStageCommand({
        SecretId: "db/login",
        VersionStage: "AWSCURRENT",
        RemoveFromVersionId: third,
        MoveToVersionId: second,
      }),
    );

    // Then the two values have changed places.
    assertIdentical(await valueAt(secretsManager, "AWSCURRENT"), "two");
    assertIdentical(await valueAt(secretsManager, "AWSPREVIOUS"), "three");
  });

  it("attaches a label nothing holds, and takes it off again", async () => {
    // Given a secret.
    const secretsManager = await versionedSecret();

    // When a new label is put on its oldest version.
    await secretsManager.updateSecretVersionStage(
      new UpdateSecretVersionStageCommand({
        SecretId: "db/login",
        VersionStage: "known-good",
        MoveToVersionId: first,
      }),
    );

    // Then the version can be read by it.
    assertIdentical(await valueAt(secretsManager, "known-good"), "one");

    // And no longer once it is removed.
    await secretsManager.updateSecretVersionStage(
      new UpdateSecretVersionStageCommand({
        SecretId: "db/login",
        VersionStage: "known-good",
        RemoveFromVersionId: first,
      }),
    );
    const error = await assertThrowsErrorAsync(async () =>
      valueAt(secretsManager, "known-good"),
    );
    assertIdentical(error.name, "ResourceNotFoundException");
  });

  it.each<[Partial<UpdateSecretVersionStageCommandInput>, string, string]>([
    [{ VersionStage: "" }, "InvalidParameterException", "VersionStage"],
    [
      { VersionStage: "x".repeat(257), MoveToVersionId: first },
      "InvalidParameterException",
      "at most 256 characters",
    ],
    [
      { VersionStage: "AWSCURRENT" },
      "InvalidParameterException",
      "Either MoveToVersionId or RemoveFromVersionId",
    ],
    [
      { VersionStage: "AWSCURRENT", MoveToVersionId: second },
      "InvalidParameterException",
      `attached to version ${third}`,
    ],
    [
      {
        VersionStage: "AWSCURRENT",
        MoveToVersionId: second,
        RemoveFromVersionId: first,
      },
      "InvalidParameterException",
      `not attached to version ${first}`,
    ],
    [
      { VersionStage: "AWSCURRENT", RemoveFromVersionId: third },
      "InvalidParameterException",
      "can't be completely removed",
    ],
    [
      { VersionStage: "blue", MoveToVersionId: "absent" },
      "ResourceNotFoundException",
      "absent",
    ],
  ])("refuses %j", async (input, name, reason) => {
    // Given a secret with three versions.
    const secretsManager = await versionedSecret();

    // When a label is moved in a way Secrets Manager does not allow.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId: "db/login",
          VersionStage: undefined,
          ...input,
        }),
      ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSecretsManagerError);
    assertIdentical(error.name, name);
    assertStringIncludes(error.message, reason);
  });

  it("refuses to make a version with no value current", async () => {
    // Given a secret with a version a rotation has yet to give a value.
    const secretsManager = await versionedSecret();
    const secret = secretsManager.findSecret("db/login");
    const current = secret?.versions.current;
    assertNonNullable(secret);
    assertNonNullable(current);
    secret.versions.add(
      new SimSecretsManagerSecretVersion({
        versionId: "pending",
        createdDate: new Date(),
      }),
      ["AWSPENDING"],
    );

    // When AWSCURRENT is moved to it.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId: "db/login",
          VersionStage: "AWSCURRENT",
          RemoveFromVersionId: current.versionId,
          MoveToVersionId: "pending",
        }),
      ),
    );

    // Then it is refused.
    assertStringIncludes(error.message, "has no value");
  });
});

describe("Secrets Manager ListSecretVersionIds", () => {
  it("lists the labelled versions, and the day each was read", async () => {
    // Given a secret whose current value has been read.
    const secretsManager = await versionedSecret();
    await valueAt(secretsManager, "AWSCURRENT");

    // When its versions are listed.
    const listed = await secretsManager.listSecretVersionIds(
      new ListSecretVersionIdsCommand({ SecretId: "db/login" }),
    );

    // Then the deprecated one is left out.
    const versions = listed.Versions ?? [];
    assertArrayEquals(
      versions.map((version) => version.VersionId),
      [second, third],
    );
    assertUndefined(versions[0]?.LastAccessedDate);
    assertIdentical(
      versions[1]?.LastAccessedDate?.toISOString(),
      "2026-03-10T00:00:00.000Z",
    );
    assertArrayEquals(versions[1].KmsKeyIds ?? [], ["DefaultEncryptionKey"]);
  });

  it("includes deprecated versions when asked, a page at a time", async () => {
    // Given a secret with three versions.
    const secretsManager = await versionedSecret();

    // When every version is listed two at a time.
    const page = await secretsManager.listSecretVersionIds(
      new ListSecretVersionIdsCommand({
        SecretId: "db/login",
        IncludeDeprecated: true,
        MaxResults: 2,
      }),
    );
    const rest = await secretsManager.listSecretVersionIds(
      new ListSecretVersionIdsCommand({
        SecretId: "db/login",
        IncludeDeprecated: true,
        MaxResults: 2,
        NextToken: page.NextToken,
      }),
    );

    // Then the pages divide the versions between them.
    assertArrayLength(page.Versions ?? [], 2);
    assertArrayEquals(rest.Versions?.at(0)?.VersionStages ?? [], [
      "AWSCURRENT",
    ]);
    assertUndefined(rest.NextToken);
  });

  it("reports the key each version was encrypted under", async () => {
    // Given a secret under a customer managed key.
    const simAws = new SimAws();
    const key = await simAws.kms().createKey(new CreateKeyCommand({}));
    const keyId = key.KeyMetadata?.KeyId;
    assertNonNullable(keyId);
    await simAws.secretsManager().createSecret(
      new CreateSecretCommand({
        Name: "db/login",
        SecretString: "hunter2",
        KmsKeyId: keyId,
      }),
    );

    // When its versions are listed.
    const listed = await simAws
      .secretsManager()
      .listSecretVersionIds(
        new ListSecretVersionIdsCommand({ SecretId: "db/login" }),
      );

    // Then the version names it.
    assertArrayEquals(listed.Versions?.at(0)?.KmsKeyIds ?? [], [keyId]);
  });
});
