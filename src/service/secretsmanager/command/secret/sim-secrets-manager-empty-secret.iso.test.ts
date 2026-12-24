import {
  CreateSecretCommand,
  DescribeSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  UpdateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerResourceNotFoundException,
} from "../../error/sim-secrets-manager.error.js";

describe("A simulated secret with no value", () => {
  it("is created with no versions, and cannot be read", async () => {
    // Given a secret created with a name and nothing else.
    const secretsManager = new SimAws().secretsManager();
    const created = await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login" }),
    );

    // When its value is read.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.getSecretValue(
        new GetSecretValueCommand({ SecretId: "db/login" }),
      ),
    );

    // Then the secret is there and the value is what is missing.
    assertUndefined(created.VersionId);
    const described = await secretsManager.describeSecret(
      new DescribeSecretCommand({ SecretId: "db/login" }),
    );
    assertObjectEquals(described.VersionIdsToStages, {});
    assertInstanceOf(error, SimSecretsManagerResourceNotFoundException);
    assertStringIncludes(error.message, "secret value");
    assertStringIncludes(error.message, "AWSCURRENT");
  });

  it("makes its first version current whatever labels it is given", async () => {
    // Given an empty secret.
    const secretsManager = new SimAws().secretsManager();
    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login" }),
    );

    // When its first value is written under another label.
    const put = await secretsManager.putSecretValue(
      new PutSecretValueCommand({
        SecretId: "db/login",
        SecretString: "hunter2",
        VersionStages: ["blue"],
      }),
    );

    // Then the version is current too.
    assertArrayEquals(put.VersionStages ?? [], ["blue", "AWSCURRENT"]);
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.SecretString, "hunter2");
  });

  it("gives the current label to the first of two writes at once", async () => {
    // Given an empty secret.
    const secretsManager = new SimAws().secretsManager();
    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login" }),
    );

    // When a pending version is written before a plain write has finished.
    const [plain, pending] = await Promise.all([
      secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId: "db/login",
          SecretString: "current",
        }),
      ),
      secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId: "db/login",
          SecretString: "pending",
          VersionStages: ["AWSPENDING"],
        }),
      ),
    ]);

    // Then the plain write stays current.
    assertArrayEquals(plain.VersionStages ?? [], ["AWSCURRENT"]);
    assertArrayEquals(pending.VersionStages ?? [], ["AWSPENDING"]);
    const read = await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "db/login" }),
    );
    assertIdentical(read.SecretString, "current");
  });

  it.each([
    {
      operation: "CreateSecret",
      name: "AddReplicaRegions",
      send: async (simAws: SimAws): Promise<unknown> =>
        simAws.secretsManager().createSecret(
          new CreateSecretCommand({
            Name: "db/login",
            AddReplicaRegions: [{ Region: "eu-west-1" }],
          }),
        ),
    },
    {
      operation: "UpdateSecret",
      name: "Type",
      send: async (simAws: SimAws): Promise<unknown> =>
        simAws.secretsManager().updateSecret(
          new UpdateSecretCommand({
            SecretId: "db/login",
            Type: "SalesforceClientSecret",
          }),
        ),
    },
  ])("refuses $operation $name by name", async ({ operation, name, send }) => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a request carries an input with no simulated behaviour.
    const error = await assertThrowsErrorAsync(async () => send(simAws));

    // Then the input is named.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertIdentical(error.message, `${operation} ${name} is not simulated`);
  });
});
