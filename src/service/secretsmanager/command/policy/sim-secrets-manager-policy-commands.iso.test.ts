import {
  CreateSecretCommand,
  DeleteResourcePolicyCommand,
  GetResourcePolicyCommand,
  GetSecretValueCommand,
  PutResourcePolicyCommand,
  ValidateResourcePolicyCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import type { SimIamPolicyDocumentStatement } from "../../../iam/policy/sim-iam-policy.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";

async function simAwsWithSecret(): Promise<SimAws> {
  const simAws = new SimAws();
  await simAws
    .secretsManager()
    .createSecret(
      new CreateSecretCommand({ Name: "db/login", SecretString: "hunter2" }),
    );

  return simAws;
}

function readPolicy(statement: Partial<SimIamPolicyDocumentStatement>): string {
  return simIamPolicyDocumentFactory.make({
    Statement: {
      Action: "secretsmanager:GetSecretValue",
      Resource: "*",
      ...statement,
    },
  });
}

describe("A simulated secret's resource policy", () => {
  it("lets in a Role with no policy of its own", async () => {
    // Given a Role that may do nothing with secrets.
    const simAws = await simAwsWithSecret();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["s3:GetObject"] },
      simAws,
    );

    // When the secret's policy admits it.
    await simAws.secretsManager().putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: readPolicy({ Principal: { AWS: role.Arn } }),
      }),
    );

    // Then it can read the secret.
    const read = await simAws
      .secretsManager()
      .getSecretValue(new GetSecretValueCommand({ SecretId: "db/login" }), {
        caller: { kind: "arn", arn: role.Arn },
      });
    assertIdentical(read.SecretString, "hunter2");
  });

  it("shuts out a Role its own policy lets in", async () => {
    // Given a Role allowed to read secrets.
    const simAws = await simAwsWithSecret();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["secretsmanager:GetSecretValue"] },
      simAws,
    );

    // When the secret's policy denies it.
    await simAws.secretsManager().putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: readPolicy({
          Effect: "Deny",
          Principal: { AWS: role.Arn },
        }),
      }),
    );

    // Then it is denied.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .secretsManager()
        .getSecretValue(new GetSecretValueCommand({ SecretId: "db/login" }), {
          caller: { kind: "arn", arn: role.Arn },
        }),
    );
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("is reported as it was written, and can be removed", async () => {
    // Given a secret with a policy.
    const simAws = await simAwsWithSecret();
    const secretsManager = simAws.secretsManager();
    const policy = readPolicy({ Principal: { AWS: "888888888888" } });
    await secretsManager.putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: policy,
      }),
    );

    // When it is read back, removed and read again.
    const attached = await secretsManager.getResourcePolicy(
      new GetResourcePolicyCommand({ SecretId: "db/login" }),
    );
    await secretsManager.deleteResourcePolicy(
      new DeleteResourcePolicyCommand({ SecretId: "db/login" }),
    );
    const removed = await secretsManager.getResourcePolicy(
      new GetResourcePolicyCommand({ SecretId: "db/login" }),
    );

    // Then the first read has the string it was set with, and the second has
    // the secret and no policy.
    assertIdentical(attached.ResourcePolicy, policy);
    assertIdentical(removed.Name, "db/login");
    assertUndefined(removed.ResourcePolicy);
  });

  it.each([
    { reason: "no policy", policy: "", name: "InvalidParameterException" },
    {
      reason: "a policy that is not JSON",
      policy: "{",
      name: "MalformedPolicyDocumentException",
    },
    {
      reason: "a policy that is too long",
      policy: " ".repeat(20_481),
      name: "InvalidParameterException",
    },
    {
      reason: "a statement with no principal",
      policy: readPolicy({}),
      name: "MalformedPolicyDocumentException",
    },
    {
      reason: "a statement with both kinds of principal",
      policy: readPolicy({ Principal: "*", NotPrincipal: "*" }),
      name: "MalformedPolicyDocumentException",
    },
    ...[null, {}, "888888888888", { AWS: [] }, { AWS: 7 }, { Aws: "*" }].map(
      (principal) => ({
        reason: `the principal ${JSON.stringify(principal)}`,
        policy: JSON.stringify({
          Statement: {
            Effect: "Allow",
            Principal: principal,
            Action: "secretsmanager:GetSecretValue",
            Resource: "*",
          },
        }),
        name: "MalformedPolicyDocumentException",
      }),
    ),
  ])("refuses $reason", async ({ policy, name }) => {
    // Given a secret.
    const simAws = await simAwsWithSecret();

    // When the policy is attached.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.secretsManager().putResourcePolicy(
        new PutResourcePolicyCommand({
          SecretId: "db/login",
          ResourcePolicy: policy,
        }),
      ),
    );

    // Then it is refused.
    assertIdentical(error.name, name);
  });

  it.each<[string, Partial<SimIamPolicyDocumentStatement>]>([
    ["every principal", { Principal: "*" }],
    ["every AWS principal", { Principal: { AWS: ["*"] } }],
    ["all but one principal", { NotPrincipal: { AWS: "888888888888" } }],
  ])("blocks a policy admitting %s when asked", async (_, statement) => {
    // Given a secret, and a policy opening it to anyone.
    const simAws = await simAwsWithSecret();

    // When the policy is attached with BlockPublicPolicy.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.secretsManager().putResourcePolicy(
        new PutResourcePolicyCommand({
          SecretId: "db/login",
          ResourcePolicy: readPolicy(statement),
          BlockPublicPolicy: true,
        }),
      ),
    );

    // Then it is refused.
    assertIdentical(error.name, "PublicPolicyException");
  });

  it("does not block a wildcard principal held to a condition", async () => {
    // Given a secret, and a policy narrowed to one organization.
    const simAws = await simAwsWithSecret();

    // When the policy is attached with BlockPublicPolicy, then it is accepted.
    const put = await simAws.secretsManager().putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: readPolicy({
          Principal: "*",
          Condition: { StringEquals: { "aws:PrincipalOrgID": "o-example" } },
        }),
        BlockPublicPolicy: true,
      }),
    );
    assertIdentical(put.Name, "db/login");
  });
});

describe("Secrets Manager ValidateResourcePolicy", () => {
  it("passes a policy it would accept, and attaches nothing", async () => {
    // Given a secret.
    const simAws = await simAwsWithSecret();
    const secretsManager = simAws.secretsManager();

    // When a sound policy is validated.
    const validated = await secretsManager.validateResourcePolicy(
      new ValidateResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: readPolicy({ Principal: { AWS: "888888888888" } }),
      }),
    );

    // Then it passes, and the secret still has no policy.
    assertTrue(validated.PolicyValidationPassed);
    assertArrayEmpty(validated.ValidationErrors ?? []);
    const { ResourcePolicy: attached } = await secretsManager.getResourcePolicy(
      new GetResourcePolicyCommand({ SecretId: "db/login" }),
    );
    assertUndefined(attached);
  });

  it.each([
    ["PolicySyntax", "{"],
    ["PublicPolicy", readPolicy({ Principal: "*" })],
  ])("reports a failed %s check", async (check, policy) => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When an unsound policy is validated against no secret in particular.
    const validated = await simAws
      .secretsManager()
      .validateResourcePolicy(
        new ValidateResourcePolicyCommand({ ResourcePolicy: policy }),
      );

    // Then the failed check is named.
    assertFalse(validated.PolicyValidationPassed);
    assertIdentical(validated.ValidationErrors?.at(0)?.CheckName, check);
  });

  it("reports a policy that locks its caller out", async () => {
    // Given a Role that may manage a secret's policy.
    const simAws = await simAwsWithSecret();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: [
          "secretsmanager:ValidateResourcePolicy",
          "secretsmanager:PutResourcePolicy",
        ],
      },
      simAws,
    );

    // When it validates a policy denying it everything.
    const validated = await simAws.secretsManager().validateResourcePolicy(
      new ValidateResourcePolicyCommand({
        SecretId: "db/login",
        ResourcePolicy: readPolicy({
          Effect: "Deny",
          Principal: { AWS: role.Arn },
          Action: "secretsmanager:*",
        }),
      }),
      { caller: { kind: "arn", arn: role.Arn } },
    );

    // Then the policy fails that check alone.
    assertFalse(validated.PolicyValidationPassed);
    assertArrayEquals(
      (validated.ValidationErrors ?? []).map((error) => error.CheckName),
      ["CallerLockout"],
    );
  });

  it("refuses a request with no policy", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When nothing is given to validate.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .secretsManager()
        .validateResourcePolicy(
          new ValidateResourcePolicyCommand({ ResourcePolicy: undefined }),
        ),
    );

    // Then the request is refused.
    assertStringIncludes(error.message, "ResourcePolicy is required");
  });
});
