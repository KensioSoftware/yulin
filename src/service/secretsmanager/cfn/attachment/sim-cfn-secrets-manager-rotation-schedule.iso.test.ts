import { DescribeSecretCommand } from "@aws-sdk/client-secrets-manager";
import {
  assertFalse,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  currentSecretValue,
  deployRotatable,
  rotatableTemplate,
  rotationFunctionArn,
} from "../../../../../test/secretsmanager/attachment-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { CfnTemplateBodyRecord } from "../../../cloudformation/template/sim-cfn-template.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { updateSecretStack } from "../secret/sim-cfn-secrets-manager-secret-update.test-support.js";

function schedule(
  properties: SimCfnTemplateValueRecord,
): CfnTemplateBodyRecord {
  return rotatableTemplate({
    Schedule: {
      Type: "AWS::SecretsManager::RotationSchedule",
      DependsOn: ["RotatorPermission"],
      Properties: { SecretId: { Ref: "DbSecret" }, ...properties },
    },
  });
}

describe("AWS::SecretsManager::RotationSchedule", () => {
  it("turns rotation on and rotates as it deploys", async () => {
    // Given a template putting a secret on a schedule.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await deployRotatable(
      simAws,
      schedule({
        RotationLambdaARN: { "Fn::GetAtt": ["Rotator", "Arn"] },
        RotationRules: { ScheduleExpression: "rate(10 days)", Duration: "2h" },
      }),
    );

    // Then the secret is on the schedule and has been rotated.
    const described = await simAws
      .secretsManager()
      .describeSecret(new DescribeSecretCommand({ SecretId: "db/login" }));
    assertTrue(described.RotationEnabled);
    assertIdentical(described.RotationLambdaARN, rotationFunctionArn);
    assertIdentical(described.RotationRules?.Duration, "2h");
    assertNonNullable(described.LastRotatedDate);
    assertStringIncludes((await currentSecretValue(simAws)) ?? "", "rotated-");

    // And a Ref to the schedule is the secret's ARN.
    const resource = stack.getResource("Schedule");
    assertIdentical(resource?.refValue, described.ARN);
    assertIdentical(resource?.attributeValue("Id"), described.ARN);
  });

  it("leaves the value alone when told not to rotate on update", async () => {
    // Given a schedule that waits for its first window.
    const simAws = new SimAws();

    // When it is deployed.
    await deployRotatable(
      simAws,
      schedule({
        RotationLambdaARN: rotationFunctionArn,
        RotationRules: { AutomaticallyAfterDays: "30" },
        RotateImmediatelyOnUpdate: false,
      }),
    );

    // Then the deployed value is still current.
    assertIdentical(await currentSecretValue(simAws), "original");
  });

  it("follows a changed schedule, and turns rotation off when removed", async () => {
    // Given a deployed schedule.
    const simAws = new SimAws();
    const first = schedule({
      RotationLambdaARN: rotationFunctionArn,
      RotationRules: { AutomaticallyAfterDays: 30 },
    });
    await deployRotatable(simAws, first);

    // When the Stack is updated with a different one.
    await updateSecretStack(
      simAws,
      "db-stack",
      schedule({
        RotationLambdaARN: rotationFunctionArn,
        RotationRules: { AutomaticallyAfterDays: 7 },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the secret is on the new one.
    const secret = simAws.secretsManager().findSecret("db/login");
    assertNonNullable(secret?.rotation);
    assertIdentical(
      secret.rotation.rules?.describe().AutomaticallyAfterDays,
      7,
    );
    assertTrue(secret.rotation.enabled);

    // And an update that drops the schedule turns rotation off.
    await updateSecretStack(simAws, "db-stack", rotatableTemplate({}));
    assertFalse(secret.rotation.enabled);
  });

  it.each<[string, SimCfnTemplateValueRecord]>([
    [
      "RotationSchedule with HostedRotationLambda",
      { HostedRotationLambda: { RotationType: "MySQLSingleUser" } },
    ],
    [
      "is not a simulated Lambda function",
      { RotationLambdaARN: `${rotationFunctionArn}-elsewhere` },
    ],
    [
      "is not simulated",
      {
        RotationLambdaARN: rotationFunctionArn,
        RotationRules: { ScheduleExpression: "cron(0 8 L * ? *)" },
      },
    ],
  ])("is skipped where it %s", async (reason, properties) => {
    // Given a schedule asking for something with no simulated counterpart.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await deployRotatable(simAws, schedule(properties));

    // Then the schedule is skipped and the secret is still there.
    const resource = stack.getResource("Schedule");
    assertNonNullable(resource);
    assertTrue(resource.skipped);
    assertStringIncludes(resource.skippedReason ?? "", reason);
    assertIdentical(await currentSecretValue(simAws), "original");
  });

  it("fails on rules real Secrets Manager refuses", async () => {
    // Given a schedule more frequent than Secrets Manager allows.
    const simAws = new SimAws();

    // When it is deployed, then the deployment fails as it would on AWS.
    const error = await assertThrowsErrorAsync(async () =>
      deployRotatable(
        simAws,
        schedule({
          RotationLambdaARN: rotationFunctionArn,
          RotationRules: { ScheduleExpression: "rate(1 hour)" },
        }),
      ),
    );
    assertStringIncludes(error.message, "between 4 hours and 999 days");
  });

  it("fails when the secret does not exist", async () => {
    // Given a schedule for a secret that is not there.
    const simAws = new SimAws();

    // When it is deployed, then the deployment fails.
    const error = await assertThrowsErrorAsync(async () =>
      deployRotatable(simAws, schedule({ SecretId: "absent" })),
    );
    assertStringIncludes(error.message, "can't find the specified secret");
  });
});
