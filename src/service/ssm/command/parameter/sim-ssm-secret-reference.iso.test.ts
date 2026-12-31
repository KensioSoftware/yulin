import {
  CreateSecretCommand,
  DeleteSecretCommand,
  PutSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  DescribeParametersCommand,
  GetParameterCommand,
  GetParameterHistoryCommand,
  GetParametersByPathCommand,
  GetParametersCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimSsmParameterNotFound,
  SimSsmParameterPatternMismatchException,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";
import { SimSsm } from "../../sim-ssm.js";

describe("SSM references to Secrets Manager secrets", () => {
  const secretId = "myapp/db/password";
  const referenceName = `/aws/reference/secretsmanager/${secretId}`;

  async function simAwsWithSecret(name = secretId): Promise<SimAws> {
    const simAws = new SimAws();

    await simAws
      .secretsManager()
      .createSecret(
        new CreateSecretCommand({ Name: name, SecretString: "first" }),
      );

    return simAws;
  }

  async function overwriteSecret(simAws: SimAws): Promise<void> {
    await simAws.secretsManager().putSecretValue(
      new PutSecretValueCommand({
        SecretId: secretId,
        SecretString: "second",
      }),
    );
  }

  function read(simAws: SimAws, name: string) {
    return simAws
      .ssm()
      .getParameter(
        new GetParameterCommand({ Name: name, WithDecryption: true }),
      );
  }

  it("reads a secret as a SecureString carrying the secret's metadata", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();
    const secret = await simAws
      .secretsManager()
      .getSecretValue({ input: { SecretId: secretId } });
    assertNonNullable(secret.CreatedDate);

    // When it is read through Parameter Store.
    const { Parameter: parameter } = await read(simAws, referenceName);

    // Then it has the shape the AWS documentation shows for a reference.
    assertNonNullable(parameter);
    expect(parameter).toMatchObject({
      Name: referenceName,
      Type: "SecureString",
      Value: "first",
      Version: 0,
      ARN: secret.ARN,
      LastModifiedDate: secret.CreatedDate,
    });
    assertUndefined(parameter.Selector);

    // And SourceResult is what Secrets Manager answered with.
    assertNonNullable(parameter.SourceResult);
    expect(JSON.parse(parameter.SourceResult)).toStrictEqual({
      ARN: secret.ARN,
      Name: secretId,
      VersionId: secret.VersionId,
      SecretString: "first",
      VersionStages: ["AWSCURRENT"],
      CreatedDate: secret.CreatedDate.getTime() / 1000,
    });
  });

  it("leaves SourceResult off an ordinary parameter", async () => {
    // Given a parameter of Parameter Store's own.
    const simAws = new SimAws();
    await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name: "/myapp/db-host",
        Type: "String",
        Value: "db.internal",
      }),
    );

    // When it is read.
    const { Parameter: parameter } = await read(simAws, "/myapp/db-host");

    // Then it names no source.
    assertUndefined(parameter?.SourceResult);
  });

  it("reads the value a secret holds now, without keeping an earlier one", async () => {
    // Given a secret already read once through Parameter Store.
    const simAws = await simAwsWithSecret();
    await read(simAws, referenceName);

    // When the secret changes and is read again.
    await overwriteSecret(simAws);
    const { Parameter: parameter } = await read(simAws, referenceName);

    // Then the new value comes back, still as version 0.
    assertIdentical(parameter?.Value, "second");
    assertIdentical(parameter.Version, 0);
  });

  it("selects a version by its staging label", async () => {
    // Given a secret with a current and a previous version.
    const simAws = await simAwsWithSecret();
    await overwriteSecret(simAws);

    // When the previous one is asked for.
    const { Parameter: parameter } = await read(
      simAws,
      `${referenceName}:AWSPREVIOUS`,
    );

    // Then it comes back, with the selector reported apart from the name.
    assertIdentical(parameter?.Value, "first");
    assertIdentical(parameter.Selector, ":AWSPREVIOUS");
    assertIdentical(parameter.Name, referenceName);
  });

  it("selects a version by its version id", async () => {
    // Given a secret overwritten since its first version.
    const simAws = await simAwsWithSecret();
    const first = await simAws
      .secretsManager()
      .getSecretValue({ input: { SecretId: secretId } });
    await overwriteSecret(simAws);

    // When the first version is asked for by id.
    const selector = `:${String(first.VersionId)}`;
    const { Parameter: parameter } = await read(
      simAws,
      `${referenceName}${selector}`,
    );

    // Then its value comes back.
    assertIdentical(parameter?.Value, "first");
    assertIdentical(parameter.Selector, selector);
  });

  it("refuses a staging label with a character a reference cannot hold", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When its reference names a stage with a disallowed symbol.
    const error = await assertThrowsErrorAsync(async () =>
      read(simAws, `${referenceName}:release+1`),
    );

    // Then the reference fails.
    assertInstanceOf(error, SimSsmValidationException);
    assertStringIncludes(error.message, "release+1");
  });

  it("keeps the leading slash of a secret whose name starts with one", async () => {
    // Given a secret named as a path.
    const simAws = await simAwsWithSecret("/myapp/db");

    // When it is referenced with its whole name after the prefix.
    const { Parameter: parameter } = await read(
      simAws,
      "/aws/reference/secretsmanager//myapp/db",
    );

    // Then the secret is found.
    assertIdentical(parameter?.Value, "first");
  });

  it.each([undefined, false])(
    "refuses a read with WithDecryption %s",
    async (withDecryption) => {
      // Given a secret.
      const simAws = await simAwsWithSecret();

      // When it is read without asking for decryption, alone or in a batch.
      const single = await assertThrowsErrorAsync(async () =>
        simAws.ssm().getParameter(
          new GetParameterCommand({
            Name: referenceName,
            WithDecryption: withDecryption,
          }),
        ),
      );
      const batch = await assertThrowsErrorAsync(async () =>
        simAws.ssm().getParameters(
          new GetParametersCommand({
            Names: [referenceName],
            WithDecryption: withDecryption,
          }),
        ),
      );

      // Then neither hands back a secret or a ciphertext.
      assertInstanceOf(single, SimSsmValidationException);
      assertStringIncludes(single.message, "WithDecryption");
      assertInstanceOf(batch, SimSsmValidationException);
    },
  );

  it("reads secrets and parameters in one batch", async () => {
    // Given a secret and a parameter.
    const simAws = await simAwsWithSecret();
    await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name: "/myapp/db-host",
        Type: "String",
        Value: "db.internal",
      }),
    );

    // When both are read together with a secret and a stage that do not exist.
    const missing = "/aws/reference/secretsmanager/missing";
    const result = await simAws.ssm().getParameters(
      new GetParametersCommand({
        Names: [
          "/myapp/db-host",
          referenceName,
          missing,
          `${referenceName}:nope`,
        ],
        WithDecryption: true,
      }),
    );

    // Then the two that exist come back and the others are invalid.
    assertArrayEquals(
      result.Parameters?.map((parameter) => parameter.Value),
      ["first", "db.internal"],
    );
    assertArrayEquals(result.InvalidParameters, [
      missing,
      `${referenceName}:nope`,
    ]);
  });

  it("reports a missing secret as a missing parameter", async () => {
    // Given no secrets.
    const simAws = new SimAws();

    // When one is referenced.
    const error = await assertThrowsErrorAsync(async () =>
      read(simAws, referenceName),
    );

    // Then Parameter Store finds nothing, and says which service answered.
    assertInstanceOf(error, SimSsmParameterNotFound);
    assertStringIncludes(error.message, "ResourceNotFoundException");
  });

  it("refuses a secret scheduled for deletion", async () => {
    // Given a secret in its recovery window.
    const simAws = await simAwsWithSecret();
    await simAws
      .secretsManager()
      .deleteSecret(new DeleteSecretCommand({ SecretId: secretId }));

    // When it is referenced.
    const error = await assertThrowsErrorAsync(async () =>
      read(simAws, referenceName),
    );

    // Then the refusal carries the Secrets Manager error.
    assertInstanceOf(error, SimSsmValidationException);
    assertStringIncludes(error.message, "InvalidRequestException");
  });

  it("refuses a binary secret", async () => {
    // Given a secret with no string to report as a value.
    const simAws = new SimAws();
    await simAws.secretsManager().createSecret(
      new CreateSecretCommand({
        Name: secretId,
        SecretBinary: new Uint8Array([1, 2, 3]),
      }),
    );

    // When it is referenced.
    const error = await assertThrowsErrorAsync(async () =>
      read(simAws, referenceName),
    );

    // Then the read says why.
    assertInstanceOf(error, SimSsmValidationException);
    assertStringIncludes(error.message, "binary");
  });

  it("finds no parameter under the bare prefix", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When the prefix is read with no secret id after it.
    const error = await assertThrowsErrorAsync(async () =>
      read(simAws, "/aws/reference/secretsmanager/"),
    );

    // Then there is no such parameter.
    assertInstanceOf(error, SimSsmParameterNotFound);
  });

  it("keeps references out of listings and history", async () => {
    // Given a secret that has been read through Parameter Store.
    const simAws = await simAwsWithSecret();
    await read(simAws, referenceName);
    const ssm = simAws.ssm();

    // When Parameter Store is asked what it holds.
    const byPath = await ssm.getParametersByPath(
      new GetParametersByPathCommand({
        Path: "/aws/reference/secretsmanager",
        Recursive: true,
        WithDecryption: true,
      }),
    );
    const described = await ssm.describeParameters(
      new DescribeParametersCommand({}),
    );
    const historyError = await assertThrowsErrorAsync(async () =>
      ssm.getParameterHistory(
        new GetParameterHistoryCommand({
          Name: referenceName,
          WithDecryption: true,
        }),
      ),
    );

    // Then the secret is nowhere in it.
    assertArrayEquals(byPath.Parameters, []);
    assertArrayEquals(described.Parameters, []);
    assertInstanceOf(historyError, SimSsmParameterNotFound);
  });

  it("refuses to write a parameter under the reference prefix", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When its reference is written to.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().putParameter(
        new PutParameterCommand({
          Name: referenceName,
          Type: "SecureString",
          Value: "overwritten",
        }),
      ),
    );

    // Then the reserved name is refused.
    assertInstanceOf(error, SimSsmParameterPatternMismatchException);
  });

  it("finds no secret from a standalone Parameter Store", async () => {
    // Given a Parameter Store with no Secrets Manager beside it.
    const ssm = new SimSsm();

    // When a secret is referenced.
    const error = await assertThrowsErrorAsync(async () =>
      ssm.getParameter(
        new GetParameterCommand({ Name: referenceName, WithDecryption: true }),
      ),
    );

    // Then there is none to find.
    assertInstanceOf(error, SimSsmParameterNotFound);
    assertStringIncludes(error.message, "without a Secrets Manager");
  });
});
