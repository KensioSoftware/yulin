import {
  AttachRolePolicyCommand,
  CreateRoleCommand,
  CreateUserCommand,
  ListAttachedRolePoliciesCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import {
  assertFalse,
  assertInstanceOf,
  assertArrayEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";
import { SimAws } from "../../../../aws/sim-aws.js";
import { makeSimAwsAccountId } from "../../../../aws/sim-aws-account.js";
import { SimIamNoSuchEntity } from "../../../error/sim-iam.error.js";

const trustPolicy = JSON.stringify({
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "lambda.amazonaws.com" },
      Action: "sts:AssumeRole",
    },
  ],
});

describe("IAM ListAttachedRolePoliciesCommand", () => {
  it("lists every policy attached to a Role", async () => {
    // Given a Role with a catalogued and an uncatalogued AWS-managed policy
    // attached.
    const simIam = new SimAws().iam();
    const roleName = faker.string.alpha(12);
    await simIam.createRole(
      new CreateRoleCommand({
        RoleName: roleName,
        AssumeRolePolicyDocument: trustPolicy,
      }),
    );
    for (const policyArn of [
      "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
      "arn:aws:iam::aws:policy/AmazonMacieFullAccess",
    ]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- attachment order is what is listed.
      await simIam.attachRolePolicy(
        new AttachRolePolicyCommand({
          RoleName: roleName,
          PolicyArn: policyArn,
        }),
      );
    }

    // When the Role's attached policies are listed.
    const output = await simIam.listAttachedRolePolicies(
      new ListAttachedRolePoliciesCommand({ RoleName: roleName }),
    );

    // Then both are listed by name and ARN.
    assertFalse(output.IsTruncated);
    assertArrayEquals(output.AttachedPolicies, [
      {
        PolicyName: "AWSLambdaBasicExecutionRole",
        PolicyArn:
          "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
      },
      {
        PolicyName: "AmazonMacieFullAccess",
        PolicyArn: "arn:aws:iam::aws:policy/AmazonMacieFullAccess",
      },
    ]);
  });

  it("narrows the list to a path prefix", async () => {
    // Given a Role with policies on two paths.
    const simIam = new SimAws().iam();
    const roleName = faker.string.alpha(12);
    await simIam.createRole(
      new CreateRoleCommand({
        RoleName: roleName,
        AssumeRolePolicyDocument: trustPolicy,
      }),
    );
    await simIam.attachRolePolicy(
      new AttachRolePolicyCommand({
        RoleName: roleName,
        PolicyArn: "arn:aws:iam::aws:policy/AmazonS3ReadOnlyAccess",
      }),
    );
    await simIam.attachRolePolicy(
      new AttachRolePolicyCommand({
        RoleName: roleName,
        PolicyArn:
          "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy",
      }),
    );

    // When the listing asks for the service-role path.
    const output = await simIam.listAttachedRolePolicies(
      new ListAttachedRolePoliciesCommand({
        RoleName: roleName,
        PathPrefix: "/service-role/",
      }),
    );

    // Then only the policy on that path is listed.
    assertArrayEquals(output.AttachedPolicies, [
      {
        PolicyName: "AmazonECSTaskExecutionRolePolicy",
        PolicyArn:
          "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy",
      },
    ]);
  });

  it("authorizes the caller against the Role's path", async () => {
    // Given a Role under the /team/ path, and a User allowed to list the
    // attachments of Roles under that path only.
    const accountId = makeSimAwsAccountId();
    const simIam = new SimAws().account(accountId).iam();
    const roleName = faker.string.alpha(12);
    await simIam.createRole(
      new CreateRoleCommand({
        RoleName: roleName,
        Path: "/team/",
        AssumeRolePolicyDocument: trustPolicy,
      }),
    );
    const operator = await simIam.createUser(
      new CreateUserCommand({ UserName: faker.string.alpha(12) }),
    );
    await simIam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: operator.User.UserName,
        PolicyName: "ListTeamRoles",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Action: "iam:ListAttachedRolePolicies",
              Resource: `arn:aws:iam::${accountId}:role/team/*`,
            },
          ],
        }),
      }),
    );

    // When the User lists the Role's attachments.
    const output = await simIam.listAttachedRolePolicies(
      new ListAttachedRolePoliciesCommand({ RoleName: roleName }),
      { caller: { kind: "arn", arn: operator.User.Arn } },
    );

    // Then the request is allowed.
    assertArrayEquals(output.AttachedPolicies, []);
  });

  it("refuses a Role that does not exist", async () => {
    const simIam = new SimAws().iam();

    const error = await assertThrowsErrorAsync(async () =>
      simIam.listAttachedRolePolicies(
        new ListAttachedRolePoliciesCommand({ RoleName: "MissingRole" }),
      ),
    );

    assertInstanceOf(error, SimIamNoSuchEntity);
  });

  it("requires a RoleName", async () => {
    const simIam = new SimAws().iam();

    await assertThrowsErrorAsync(async () =>
      simIam.listAttachedRolePolicies(
        new ListAttachedRolePoliciesCommand({ RoleName: undefined }),
      ),
    );
  });
});
