import { CreateKeyCommand } from "@aws-sdk/client-kms";
import { CreateSecretCommand } from "@aws-sdk/client-secrets-manager";
import { GetParameterCommand, GetParametersCommand } from "@aws-sdk/client-ssm";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimKmsAccessDeniedException } from "../../../kms/error/sim-kms.error.js";

describe("SSM secret reference IAM authorization", () => {
  const referenceName = "/aws/reference/secretsmanager/db-password";

  async function simAwsWithSecret(): Promise<SimAws> {
    const simAws = new SimAws();

    await simAws.secretsManager().createSecret(
      new CreateSecretCommand({
        Name: "db-password",
        SecretString: "hunter2",
      }),
    );

    return simAws;
  }

  async function readAs(simAws: SimAws, actions: readonly string[]) {
    const role = await simIamRoleWithPolicyFactory.make({ actions }, simAws);

    return await simAws
      .ssm()
      .getParameter(
        new GetParameterCommand({ Name: referenceName, WithDecryption: true }),
        { caller: { kind: "arn", arn: role.Arn } },
      );
  }

  it("reads for a caller allowed both the parameter and the secret", async () => {
    // Given a secret under the AWS managed key.
    const simAws = await simAwsWithSecret();

    // When a Role holding both permissions reads it.
    const read = await readAs(simAws, [
      "ssm:GetParameter",
      "secretsmanager:GetSecretValue",
    ]);

    // Then it gets the value.
    assertIdentical(read.Parameter?.Value, "hunter2");
  });

  it("denies a caller without the Secrets Manager permission", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When a Role holding only the SSM permission reads it.
    const error = await assertThrowsErrorAsync(async () =>
      readAs(simAws, ["ssm:GetParameter"]),
    );

    // Then Secrets Manager denies it.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "secretsmanager:GetSecretValue");
  });

  it("denies a caller without the SSM permission", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When a Role holding only the Secrets Manager permission reads it.
    const error = await assertThrowsErrorAsync(async () =>
      readAs(simAws, ["secretsmanager:GetSecretValue"]),
    );

    // Then Parameter Store denies it, naming the reference's parameter ARN.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "ssm:GetParameter");
    assertStringIncludes(error.message, `:parameter${referenceName}`);
  });

  it("fails a whole batch holding a secret the caller may not read", async () => {
    // Given a secret, and a Role with only the SSM permission.
    const simAws = await simAwsWithSecret();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ssm:GetParameters"] },
      simAws,
    );

    // When the Role reads it in a batch.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().getParameters(
        new GetParametersCommand({
          Names: [referenceName],
          WithDecryption: true,
        }),
        { caller: { kind: "arn", arn: role.Arn } },
      ),
    );

    // Then the denial is raised, and not reported as an invalid name.
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("needs kms:Decrypt for a secret under a customer managed key", async () => {
    // Given a secret under a customer managed key.
    const simAws = new SimAws();
    const key = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(key.KeyMetadata?.Arn);
    await simAws.secretsManager().createSecret(
      new CreateSecretCommand({
        Name: "db-password",
        SecretString: "hunter2",
        KmsKeyId: key.KeyMetadata.Arn,
      }),
    );

    // When a Role with no KMS permission reads it.
    const error = await assertThrowsErrorAsync(async () =>
      readAs(simAws, ["ssm:GetParameter", "secretsmanager:GetSecretValue"]),
    );

    // Then the KMS denial comes through as it is.
    assertInstanceOf(error, SimKmsAccessDeniedException);
  });
});
