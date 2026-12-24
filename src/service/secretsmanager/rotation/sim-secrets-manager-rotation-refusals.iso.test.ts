import {
  CreateSecretCommand,
  DeleteSecretCommand,
  RotateSecretCommand,
  type RotateSecretCommandInput,
} from "@aws-sdk/client-secrets-manager";
import { DeleteFunctionCommand } from "@aws-sdk/client-lambda";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";
import {
  rotatableSecretFactory,
  rotationFunctionName,
} from "../../../../test/secretsmanager/rotation-fixture.js";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimSecretsManagerAccessDeniedException,
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerInvalidRequestException,
} from "../error/sim-secrets-manager.error.js";
import { SimSecretsManager } from "../sim-secrets-manager.js";
import { SimSecretsManagerNoRotationFunctions } from "./sim-secrets-manager-rotation-functions.js";

describe("Refusing to rotate a simulated secret", () => {
  it("needs a rotation function", async () => {
    // Given a secret no function has been named for.
    const { secretsManager } = await rotatableSecretFactory.make();

    // When it is rotated without naming one.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({ SecretId: "db/login" }),
      ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimSecretsManagerInvalidRequestException);
    assertStringIncludes(error.message, "No Lambda rotation function");
  });

  it("needs the function to admit Secrets Manager", async () => {
    // Given a function whose policy admits nobody.
    const { secretsManager, functionArn } = await rotatableSecretFactory.make({
      permitted: false,
    });

    // When the secret is rotated with it.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
        }),
      ),
    );

    // Then the refusal names the principal the policy has to admit.
    assertInstanceOf(error, SimSecretsManagerAccessDeniedException);
    assertIdentical(error.name, "AccessDeniedException");
    assertStringIncludes(error.message, "secretsmanager.amazonaws.com");
  });

  it.each([
    "arn:aws:lambda:us-east-1:888888888888:function:absent",
    "not-an-arn",
  ])("needs the function to exist: %s", async (functionArn) => {
    // Given a secret.
    const { secretsManager } = await rotatableSecretFactory.make();

    // When it is rotated with a function the simulation does not hold.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
        }),
      ),
    );

    // Then the function is named as missing.
    assertInstanceOf(error, SimSecretsManagerAccessDeniedException);
    assertStringIncludes(error.message, "is not a simulated Lambda function");
  });

  it("needs the caller to be allowed to invoke the function", async () => {
    // Given a Role that may rotate secrets and nothing else.
    const { simAws, secretsManager, functionArn } =
      await rotatableSecretFactory.make();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["secretsmanager:RotateSecret"] },
      simAws,
    );

    // When it rotates the secret.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
        }),
        { caller: { kind: "arn", arn: role.Arn } },
      ),
    );

    // Then it is the function it is denied.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "lambda:InvokeFunction");
  });

  it("refuses a secret scheduled for deletion", async () => {
    // Given a secret waiting out its recovery window.
    const { secretsManager, functionArn } = await rotatableSecretFactory.make();
    await secretsManager.deleteSecret(
      new DeleteSecretCommand({ SecretId: "db/login" }),
    );

    // When it is rotated.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
        }),
      ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimSecretsManagerInvalidRequestException);
  });

  it("refuses the managed external secret inputs by name", async () => {
    // Given a secret.
    const { secretsManager, functionArn } = await rotatableSecretFactory.make();

    // When a rotation carries an input for a managed external secret.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
          ExternalSecretRotationRoleArn: "arn:aws:iam::888888888888:role/r",
        }),
      ),
    );

    // Then the input is named.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertStringIncludes(error.message, "ExternalSecretRotationRoleArn");
  });

  it.each<[RotateSecretCommandInput["RotationRules"], string]>([
    [{}, "either AutomaticallyAfterDays or ScheduleExpression"],
    [
      { AutomaticallyAfterDays: 1, ScheduleExpression: "rate(1 day)" },
      "either AutomaticallyAfterDays or ScheduleExpression",
    ],
    [{ AutomaticallyAfterDays: 0 }, "between 1 and 1000"],
    [{ AutomaticallyAfterDays: 1001 }, "between 1 and 1000"],
    [{ AutomaticallyAfterDays: 1.5 }, "between 1 and 1000"],
    [{ AutomaticallyAfterDays: 1, Duration: "3 hours" }, "Duration '3 hours'"],
    [{ AutomaticallyAfterDays: 1, Duration: "25h" }, "Duration '25h'"],
    [{ ScheduleExpression: "rate(3 hours)" }, "between 4 hours and 999 days"],
    [{ ScheduleExpression: "rate(1000 days)" }, "between 4 hours and 999 days"],
    [{ ScheduleExpression: "rate(5 minutes)" }, "a rotation schedule is"],
    [{ ScheduleExpression: "cron(30 8 * * ? *)" }, "opens on the hour"],
    [{ ScheduleExpression: "cron(0 8 * * ? 2030)" }, "opens on the hour"],
    [{ ScheduleExpression: "cron(0 99 * * ? *)" }, "is not valid"],
    [{ ScheduleExpression: "cron(0 * * * ? *)" }, "at most every 4 hours"],
    [{ ScheduleExpression: "cron(0 8,11 * * ? *)" }, "at most every 4 hours"],
    [
      { ScheduleExpression: "rate(4 hours)", Duration: "5h" },
      "must not extend the rotation window",
    ],
    [
      { ScheduleExpression: "cron(0 23 * * ? *)", Duration: "2h" },
      "must not extend the rotation window",
    ],
    [
      { ScheduleExpression: "cron(0 2/10 * * ? *)", Duration: "3h" },
      "must not extend the rotation window",
    ],
    [{ ScheduleExpression: "cron(0 8 L * ? *)" }, "is not simulated"],
  ])("refuses the rules %j", async (rules, reason) => {
    // Given a secret with a rotation function.
    const { secretsManager, functionArn } = await rotatableSecretFactory.make();

    // When rotation is asked for on rules Secrets Manager does not take, or
    // the simulation cannot follow.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "db/login",
          RotationLambdaARN: functionArn,
          RotationRules: rules,
        }),
      ),
    );

    // Then they are refused for that reason.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });

  it("fails a rotation whose function has gone", async () => {
    // Given a rotation that has been asked for.
    const { simAws, secretsManager, secret, functionArn } =
      await rotatableSecretFactory.make();
    await secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId: "db/login",
        RotationLambdaARN: functionArn,
      }),
    );

    // When its function is deleted before the first step.
    await simAws
      .lambda()
      .deleteFunction(
        new DeleteFunctionCommand({ FunctionName: rotationFunctionName }),
      );
    await simAws.backgroundTasksComplete();

    // Then the rotation fails.
    assertStringIncludes(
      secret.rotation?.lastFailure?.message ?? "",
      "is not a simulated Lambda function",
    );
  });

  it("cannot rotate in a Secrets Manager built on its own", async () => {
    // Given a Secrets Manager with no simulated Lambda to reach.
    const secretsManager = new SimSecretsManager();
    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "alone", SecretString: "hunter2" }),
    );

    // When a secret is rotated.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId: "alone",
          RotationLambdaARN: "arn:aws:lambda:us-east-1:888888888888:function:f",
        }),
      ),
    );

    // Then the function is missing, and nothing can invoke or admit it.
    assertInstanceOf(error, SimSecretsManagerAccessDeniedException);
    const none = new SimSecretsManagerNoRotationFunctions();
    expect(none.allows()).toBe(false);
    await expect(none.invoke("f")).rejects.toThrow("through SimAws");
  });
});
