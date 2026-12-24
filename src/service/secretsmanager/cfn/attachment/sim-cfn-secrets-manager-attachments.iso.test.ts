import {
  DeleteSecretCommand,
  GetResourcePolicyCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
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

function policy(
  statement: SimCfnTemplateValueRecord,
  blocked?: string | boolean,
): CfnTemplateBodyRecord {
  return rotatableTemplate({
    Policy: {
      Type: "AWS::SecretsManager::ResourcePolicy",
      Properties: {
        SecretId: { Ref: "DbSecret" },
        ...(blocked !== undefined && { BlockPublicPolicy: blocked }),
        ResourcePolicy: {
          Version: "2012-10-17",
          Statement: {
            Effect: "Deny",
            Action: "secretsmanager:DeleteSecret",
            Resource: "*",
            ...statement,
          },
        },
      },
    },
  });
}

describe("AWS::SecretsManager::ResourcePolicy", () => {
  it("attaches the policy, and takes it off when removed", async () => {
    // Given a template setting a policy on a secret.
    const simAws = new SimAws();

    // When it is deployed.
    await deployRotatable(
      simAws,
      policy({ Principal: { AWS: "888888888888" } }),
    );

    // Then the secret has the policy.
    const attached = await simAws
      .secretsManager()
      .getResourcePolicy(
        new GetResourcePolicyCommand({ SecretId: "db/login" }),
      );
    assertStringIncludes(
      attached.ResourcePolicy ?? "",
      "secretsmanager:DeleteSecret",
    );

    // And an update that drops the Resource takes it off.
    await updateSecretStack(simAws, "db-stack", rotatableTemplate({}));
    const secret = simAws.secretsManager().findSecret("db/login");
    assertNonNullable(secret);
    assertUndefined(secret.resourcePolicy);
  });

  it.each([true, "true", "True"])(
    "fails on a public policy when BlockPublicPolicy is %j",
    async (blocked) => {
      // Given a policy open to anyone, and BlockPublicPolicy.
      const simAws = new SimAws();

      // When it is deployed, then the deployment fails.
      const error = await assertThrowsErrorAsync(async () =>
        deployRotatable(
          simAws,
          policy({ Effect: "Allow", Principal: "*" }, blocked),
        ),
      );
      assertStringIncludes(error.message, "broad access");
    },
  );

  it.each([undefined, false, "False"])(
    "attaches a public policy when BlockPublicPolicy is %j",
    async (blocked) => {
      // Given a policy open to anyone. CloudFormation leaves public policies
      // alone unless it is told to block them.
      const simAws = new SimAws();

      // When it is deployed, then the secret has it.
      await deployRotatable(
        simAws,
        policy({ Effect: "Allow", Principal: "*" }, blocked),
      );
      const secret = simAws.secretsManager().findSecret("db/login");
      assertNonNullable(secret?.resourcePolicy);
    },
  );

  it("fails without a policy", async () => {
    // Given a Resource with no ResourcePolicy.
    const simAws = new SimAws();

    // When it is deployed, then the deployment fails naming the property.
    const error = await assertThrowsErrorAsync(async () =>
      deployRotatable(
        simAws,
        rotatableTemplate({
          Policy: {
            Type: "AWS::SecretsManager::ResourcePolicy",
            Properties: { SecretId: { Ref: "DbSecret" } },
          },
        }),
      ),
    );
    assertStringIncludes(error.message, "ResourcePolicy must be an object");
  });
});

describe("Tearing down what is set on a simulated secret", () => {
  it("passes over a secret already on its way out", async () => {
    // Given a deployed schedule and policy whose secret has since been
    // scheduled for deletion.
    const simAws = new SimAws();
    await deployRotatable(
      simAws,
      rotatableTemplate({
        Schedule: {
          Type: "AWS::SecretsManager::RotationSchedule",
          DependsOn: ["RotatorPermission"],
          Properties: {
            SecretId: { Ref: "DbSecret" },
            RotationLambdaARN: rotationFunctionArn,
          },
        },
        Policy: {
          Type: "AWS::SecretsManager::ResourcePolicy",
          Properties: {
            SecretId: { Ref: "DbSecret" },
            ResourcePolicy: { Version: "2012-10-17", Statement: [] },
          },
        },
      }),
    );
    await simAws
      .secretsManager()
      .deleteSecret(new DeleteSecretCommand({ SecretId: "db/login" }));

    // When an update drops both.
    await updateSecretStack(simAws, "db-stack", rotatableTemplate({}));

    // Then there was nothing left to undo.
    const secret = simAws.secretsManager().findSecret("db/login");
    assertTrue(secret?.isScheduledForDeletion);
  });
});

describe("AWS::SecretsManager::SecretTargetAttachment", () => {
  it("stands for the secret and records the target as ignored", async () => {
    // Given a template attaching a secret to a database, with the schedule
    // naming the attachment the way CDK writes it.
    const simAws = new SimAws();

    // When it is deployed, and torn down.
    const stack = await deployRotatable(
      simAws,
      rotatableTemplate({
        Attachment: {
          Type: "AWS::SecretsManager::SecretTargetAttachment",
          Properties: {
            SecretId: { Ref: "DbSecret" },
            TargetId: "orders-db",
            TargetType: "AWS::RDS::DBInstance",
          },
        },
        Schedule: {
          Type: "AWS::SecretsManager::RotationSchedule",
          DependsOn: ["RotatorPermission"],
          Properties: {
            SecretId: { Ref: "Attachment" },
            RotationLambdaARN: rotationFunctionArn,
          },
        },
      }),
    );

    // Then the schedule reached the secret through it.
    assertStringIncludes((await currentSecretValue(simAws)) ?? "", "rotated-");
    assertArrayEquals(
      stack.ignoredProperties.map((property) => property.path),
      ["TargetId", "TargetType"],
    );

    await updateSecretStack(simAws, "db-stack", rotatableTemplate({}));
    assertNonNullable(simAws.secretsManager().findSecret("db/login"));
  });
});

describe("AWS::SecretsManager::Secret without a value", () => {
  it("creates an empty secret, ignoring what is not simulated", async () => {
    // Given a secret with no value, replicated to another Region.
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "db-stack",
      template: {
        Resources: {
          DbSecret: {
            Type: "AWS::SecretsManager::Secret",
            Properties: {
              Name: "db/login",
              ReplicaRegions: [{ Region: "eu-west-1" }],
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    // Then the secret is there with no versions, and the replication is
    // recorded as ignored.
    const secret = simAws.secretsManager().findSecret("db/login");
    assertNonNullable(secret);
    assertUndefined(secret.versions.current);
    assertIdentical(stack.ignoredProperties[0]?.path, "ReplicaRegions");
  });
});
