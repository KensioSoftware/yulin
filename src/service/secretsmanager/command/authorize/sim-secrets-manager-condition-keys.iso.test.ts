import {
  CreateSecretCommand,
  DeleteSecretCommand,
  GetSecretValueCommand,
  PutResourcePolicyCommand,
  RotateSecretCommand,
  UpdateSecretCommand,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";
import { assertInstanceOf, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  type RotatableSecret,
  rotatableSecretFactory,
} from "../../../../../test/secretsmanager/rotation-fixture.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import type { SimIamPolicyDocumentCondition } from "../../../iam/policy/sim-iam-policy.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimSecretsManagerRequestOptions } from "../../sim-secrets-manager.js";

type Send = (
  rotatable: RotatableSecret,
  options: SimSecretsManagerRequestOptions,
) => Promise<unknown>;

interface ConditionCase {
  readonly key: string;
  readonly condition: SimIamPolicyDocumentCondition;
  readonly allowed: Send;
  readonly denied: Send;
}

const SecretId = "db/login";
const openPolicy = simIamPolicyDocumentFactory.make({
  Statement: {
    Principal: { AWS: "888888888888" },
    Action: "secretsmanager:GetSecretValue",
    Resource: "*",
  },
});

function reads(input: { VersionId?: string; VersionStage?: string }): Send {
  return async ({ secretsManager }, options) =>
    secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId, ...input }),
      options,
    );
}

function creates(input: { Name: string; Description?: string }): Send {
  return async ({ secretsManager }, options) =>
    secretsManager.createSecret(
      new CreateSecretCommand({ SecretString: "x", ...input }),
      options,
    );
}

function updates(input: { Description?: string }): Send {
  return async ({ secretsManager }, options) =>
    secretsManager.updateSecret(
      new UpdateSecretCommand({ SecretId, ...input }),
      options,
    );
}

function deletes(input: {
  RecoveryWindowInDays?: number;
  ForceDeleteWithoutRecovery?: boolean;
}): Send {
  return async ({ secretsManager }, options) =>
    secretsManager.deleteSecret(
      new DeleteSecretCommand({ SecretId, ...input }),
      options,
    );
}

function rotates(rotateImmediately?: boolean, days?: number): Send {
  return async ({ secretsManager, functionArn }, options) =>
    secretsManager.rotateSecret(
      new RotateSecretCommand({
        SecretId,
        RotationLambdaARN: functionArn,
        RotateImmediately: rotateImmediately,
        ...(days !== undefined && {
          RotationRules: { AutomaticallyAfterDays: days },
        }),
      }),
      options,
    );
}

function labels(stage: string): Send {
  return async ({ secretsManager, secret }, options) =>
    secretsManager.updateSecretVersionStage(
      new UpdateSecretVersionStageCommand({
        SecretId,
        VersionStage: stage,
        MoveToVersionId: secret.versions.current?.versionId,
      }),
      options,
    );
}

function putsPolicy(blockPublicPolicy?: boolean): Send {
  return async ({ secretsManager }, options) =>
    secretsManager.putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId,
        ResourcePolicy: openPolicy,
        BlockPublicPolicy: blockPublicPolicy,
      }),
      options,
    );
}

const cases: readonly ConditionCase[] = [
  {
    key: "SecretId",
    condition: {
      ArnLike: {
        "secretsmanager:SecretId":
          "arn:aws:secretsmanager:*:*:secret:db/login-*",
      },
    },
    allowed: reads({}),
    denied: creates({ Name: "other" }),
  },
  {
    key: "VersionStage on a read",
    condition: {
      StringEquals: { "secretsmanager:VersionStage": "AWSCURRENT" },
    },
    allowed: reads({ VersionStage: "AWSCURRENT" }),
    denied: reads({}),
  },
  {
    key: "VersionStage on a label",
    condition: { StringEquals: { "secretsmanager:VersionStage": "blue" } },
    allowed: labels("blue"),
    denied: labels("green"),
  },
  {
    key: "VersionId",
    condition: { Null: { "secretsmanager:VersionId": "true" } },
    allowed: reads({}),
    denied: reads({ VersionId: "some-version" }),
  },
  {
    key: "Name",
    condition: { StringLike: { "secretsmanager:Name": "orders/*" } },
    allowed: creates({ Name: "orders/login" }),
    denied: creates({ Name: "billing/login" }),
  },
  {
    key: "Description",
    condition: { StringEquals: { "secretsmanager:Description": "Approved" } },
    allowed: updates({ Description: "Approved" }),
    denied: updates({ Description: "Other" }),
  },
  {
    key: "ForceDeleteWithoutRecovery",
    condition: {
      BoolIfExists: { "secretsmanager:ForceDeleteWithoutRecovery": "false" },
    },
    allowed: deletes({}),
    denied: deletes({ ForceDeleteWithoutRecovery: true }),
  },
  {
    key: "RecoveryWindowInDays",
    condition: {
      NumericGreaterThanEquals: { "secretsmanager:RecoveryWindowInDays": "14" },
    },
    allowed: deletes({ RecoveryWindowInDays: 14 }),
    denied: deletes({ RecoveryWindowInDays: 7 }),
  },
  {
    key: "BlockPublicPolicy",
    condition: { Bool: { "secretsmanager:BlockPublicPolicy": "true" } },
    allowed: putsPolicy(true),
    denied: putsPolicy(),
  },
  {
    key: "RotationLambdaARN",
    condition: {
      ArnLikeIfExists: {
        "secretsmanager:RotationLambdaARN":
          "arn:aws:lambda:*:*:function:secret-rotator",
      },
    },
    allowed: rotates(),
    denied: async ({ secretsManager }, options) =>
      secretsManager.rotateSecret(
        new RotateSecretCommand({
          SecretId,
          RotationLambdaARN: "arn:aws:lambda:us-east-1:888888888888:function:x",
        }),
        options,
      ),
  },
  {
    key: "RotateImmediately",
    condition: {
      BoolIfExists: { "secretsmanager:RotateImmediately": "false" },
    },
    allowed: rotates(false),
    denied: rotates(),
  },
  {
    key: "ModifyRotationRules",
    condition: {
      BoolIfExists: { "secretsmanager:ModifyRotationRules": "false" },
    },
    allowed: rotates(),
    denied: rotates(true, 30),
  },
];

describe("Secrets Manager condition keys", () => {
  it.each(cases)(
    "tells requests apart by $key",
    async ({ condition, allowed, denied }) => {
      // Given a Role allowed every action the condition holds for.
      const rotatable = await rotatableSecretFactory.make();
      const role = await simIamRoleWithPolicyFactory.make(
        { actions: ["secretsmanager:*", "lambda:InvokeFunction"], condition },
        rotatable.simAws,
      );
      const options = { caller: { kind: "arn", arn: role.Arn } } as const;

      // When it sends a request the condition does not hold for, then it is
      // denied.
      const error = await assertThrowsErrorAsync(async () =>
        denied(rotatable, options),
      );
      assertInstanceOf(error, SimIamAccessDenied);

      // And one the condition holds for is allowed.
      await allowed(rotatable, options);
      await rotatable.simAws.backgroundTasksComplete();
    },
  );
});
