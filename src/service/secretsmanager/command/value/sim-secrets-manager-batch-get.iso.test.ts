import {
  BatchGetSecretValueCommand,
  type BatchGetSecretValueCommandInput,
  CreateSecretCommand,
  DeleteSecretCommand,
  PutSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";

async function simAwsWithSecrets(...names: readonly string[]): Promise<SimAws> {
  const simAws = new SimAws();

  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- creation order matters
    await simAws
      .secretsManager()
      .createSecret(
        new CreateSecretCommand({ Name: name, SecretString: `${name}!` }),
      );
  }

  return simAws;
}

describe("Secrets Manager BatchGetSecretValue", () => {
  it("reads listed secrets, reporting the ones it cannot", async () => {
    // Given two secrets.
    const simAws = await simAwsWithSecrets("one", "two");

    // When they are read with one that does not exist.
    const batch = await simAws
      .secretsManager()
      .batchGetSecretValue(
        new BatchGetSecretValueCommand({ SecretIdList: ["two", "no", "one"] }),
      );

    // Then the two values come back, in the order asked for.
    assertArrayEquals(
      (batch.SecretValues ?? []).map((value) => value.SecretString),
      ["two!", "one!"],
    );

    // And the other is an error against its own id.
    assertIdentical(batch.Errors?.length, 1);
    assertIdentical(batch.Errors[0]?.SecretId, "no");
    assertIdentical(batch.Errors[0].ErrorCode, "ResourceNotFoundException");
  });

  it("reads filtered secrets a page at a time", async () => {
    // Given three matching secrets, one that does not match, and one waiting
    // to be deleted.
    const simAws = await simAwsWithSecrets("p/1", "p/2", "other", "p/3", "p/4");
    const secretsManager = simAws.secretsManager();
    await secretsManager.deleteSecret(
      new DeleteSecretCommand({ SecretId: "p/4" }),
    );
    const input: BatchGetSecretValueCommandInput = {
      Filters: [{ Key: "name", Values: ["p/"] }],
      MaxResults: 2,
    };

    // When they are read two at a time.
    const page = await secretsManager.batchGetSecretValue(
      new BatchGetSecretValueCommand(input),
    );
    const rest = await secretsManager.batchGetSecretValue(
      new BatchGetSecretValueCommand({ ...input, NextToken: page.NextToken }),
    );

    // Then the pages divide them.
    assertArrayEquals(
      [page, rest].flatMap(({ SecretValues: values = [] }) =>
        values.map((value) => value.Name),
      ),
      ["p/1", "p/2", "p/3"],
    );
    assertUndefined(rest.NextToken);
    assertArrayEmpty(rest.Errors ?? []);
  });

  it("needs GetSecretValue on each secret it reads", async () => {
    // Given a Role that may batch read, and may read one of two secrets.
    const simAws = await simAwsWithSecrets("one", "two");
    const allowed = simAws.secretsManager().findSecret("one")?.arn.value;
    assertNonNullable(allowed);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["secretsmanager:BatchGetSecretValue"] },
      simAws,
    );
    await simAws.iam().putRolePolicy({
      input: {
        RoleName: role.RoleName,
        PolicyName: "ReadOne",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Action: "secretsmanager:GetSecretValue",
            Resource: allowed,
          },
        }),
      },
    });
    const options = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it reads both.
    const batch = await simAws
      .secretsManager()
      .batchGetSecretValue(
        new BatchGetSecretValueCommand({ SecretIdList: ["one", "two"] }),
        options,
      );

    // Then it gets the one and is denied the other.
    assertIdentical(batch.SecretValues?.at(0)?.Name, "one");
    assertIdentical(batch.Errors?.at(0)?.ErrorCode, "AccessDeniedException");

    // And finding secrets by filter needs ListSecrets as well.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.secretsManager().batchGetSecretValue(
        new BatchGetSecretValueCommand({
          Filters: [{ Key: "name", Values: ["one"] }],
        }),
        options,
      ),
    );
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "secretsmanager:ListSecrets");
  });

  it("reports a secret under a key the caller may not use", async () => {
    // Given three secrets, the middle one under its own key.
    const simAws = await simAwsWithSecrets("one");
    const secretsManager = simAws.secretsManager();
    const key = await simAws.kms().createKey(new CreateKeyCommand({}));
    await secretsManager.createSecret(
      new CreateSecretCommand({
        Name: "two",
        SecretString: "two!",
        KmsKeyId: key.KeyMetadata?.KeyId,
      }),
    );
    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "three", SecretString: "three!" }),
    );
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: [
          "secretsmanager:BatchGetSecretValue",
          "secretsmanager:GetSecretValue",
        ],
      },
      simAws,
    );

    // When a Role with no permission on that key reads all three.
    const batch = await secretsManager.batchGetSecretValue(
      new BatchGetSecretValueCommand({ SecretIdList: ["one", "two", "three"] }),
      { caller: { kind: "arn", arn: role.Arn } },
    );

    // Then the other two are still answered.
    assertArrayEquals(
      (batch.SecretValues ?? []).map((value) => value.SecretString),
      ["one!", "three!"],
    );
    assertArrayEquals(
      (batch.Errors ?? []).flatMap((error) => [
        error.SecretId,
        error.ErrorCode,
      ]),
      ["two", "AccessDeniedException"],
    );
  });

  it.each<[BatchGetSecretValueCommandInput, string]>([
    [{}, "either SecretIdList or Filters"],
    [
      { SecretIdList: ["one"], Filters: [{ Key: "name", Values: ["one"] }] },
      "either SecretIdList or Filters",
    ],
    [{ SecretIdList: ["one"], MaxResults: 1 }, "only be used with Filters"],
    [{ SecretIdList: [] }, "between 1 and 20 secrets"],
    [
      { Filters: [{ Key: "name", Values: ["one"] }], MaxResults: 21 },
      "MaxResults",
    ],
  ])("refuses %j", async (input, reason) => {
    // Given a secret.
    const simAws = await simAwsWithSecrets("one");

    // When a batch Secrets Manager does not take is asked for.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .secretsManager()
        .batchGetSecretValue(new BatchGetSecretValueCommand(input)),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });
});

describe("Secrets Manager PutSecretValue RotationToken", () => {
  it("refuses a token Secrets Manager could not have issued", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecrets("one");

    // When a write carries a token of the wrong shape.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.secretsManager().putSecretValue(
        new PutSecretValueCommand({
          SecretId: "one",
          SecretString: "new",
          RotationToken: "short",
        }),
      ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertStringIncludes(error.message, "RotationToken");
  });
});
