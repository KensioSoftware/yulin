import {
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";

async function taggedSecret(): Promise<SimAws> {
  const simAws = new SimAws();
  await simAws.secretsManager().createSecret(
    new CreateSecretCommand({
      Name: "db/login",
      SecretString: "hunter2",
      Tags: [
        { Key: "team", Value: "orders" },
        { Key: "stage", Value: "dev" },
      ],
    }),
  );

  return simAws;
}

describe("Tagging a simulated secret", () => {
  it("adds tags and replaces the value of one already there", async () => {
    // Given a tagged secret.
    const simAws = await taggedSecret();

    // When it is tagged with one key it has and one it does not.
    await simAws.secretsManager().tagResource(
      new TagResourceCommand({
        SecretId: "db/login",
        Tags: [
          { Key: "stage", Value: "prod" },
          { Key: "owner", Value: "dba" },
        ],
      }),
    );

    // Then the rest of its tags are kept.
    const described = await simAws
      .secretsManager()
      .describeSecret(new DescribeSecretCommand({ SecretId: "db/login" }));
    assertObjectEquals(
      Object.fromEntries(
        (described.Tags ?? []).map((tag) => [tag.Key, tag.Value]),
      ),
      { team: "orders", stage: "prod", owner: "dba" },
    );
  });

  it("removes tags by key, passing over one that is not there", async () => {
    // Given a tagged secret.
    const simAws = await taggedSecret();

    // When a key it has and a key it does not are removed.
    await simAws.secretsManager().untagResource(
      new UntagResourceCommand({
        SecretId: "db/login",
        TagKeys: ["stage", "absent"],
      }),
    );

    // Then the other tag is left.
    const described = await simAws
      .secretsManager()
      .describeSecret(new DescribeSecretCommand({ SecretId: "db/login" }));
    assertArrayEquals(
      (described.Tags ?? []).map((tag) => tag.Key),
      ["team"],
    );
  });

  it("holds a caller to the tags its policy lets it set", async () => {
    // Given a Role that may only set the stage tag to dev.
    const simAws = await taggedSecret();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["secretsmanager:TagResource"],
        condition: { StringEquals: { "aws:RequestTag/stage": "dev" } },
      },
      simAws,
    );
    const options = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it sets the tag to dev, then it is allowed.
    await simAws.secretsManager().tagResource(
      new TagResourceCommand({
        SecretId: "db/login",
        Tags: [{ Key: "stage", Value: "dev" }],
      }),
      options,
    );

    // And when it sets the tag to prod, then it is denied.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.secretsManager().tagResource(
        new TagResourceCommand({
          SecretId: "db/login",
          Tags: [{ Key: "stage", Value: "prod" }],
        }),
        options,
      ),
    );
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it.each([
    {
      reason: "no Tags",
      name: "InvalidParameterException",
      send: async (simAws: SimAws): Promise<unknown> =>
        simAws
          .secretsManager()
          .tagResource({ input: { SecretId: "db/login" } }),
    },
    {
      reason: "no TagKeys",
      name: "InvalidParameterException",
      send: async (simAws: SimAws): Promise<unknown> =>
        simAws
          .secretsManager()
          .untagResource({ input: { SecretId: "db/login" } }),
    },
    {
      reason: "more than fifty tags",
      name: "InvalidParameterException",
      send: async (simAws: SimAws): Promise<unknown> =>
        simAws.secretsManager().tagResource(
          new TagResourceCommand({
            SecretId: "db/login",
            Tags: Array.from({ length: 49 }, (_, index) => ({
              Key: `key-${String(index)}`,
              Value: "x",
            })),
          }),
        ),
    },
    {
      reason: "a secret scheduled for deletion",
      name: "InvalidRequestException",
      send: async (simAws: SimAws): Promise<unknown> => {
        await simAws
          .secretsManager()
          .deleteSecret(new DeleteSecretCommand({ SecretId: "db/login" }));

        return simAws.secretsManager().tagResource(
          new TagResourceCommand({
            SecretId: "db/login",
            Tags: [{ Key: "stage", Value: "dev" }],
          }),
        );
      },
    },
  ])("refuses a request with $reason", async ({ name, send }) => {
    // Given a tagged secret.
    const simAws = await taggedSecret();

    // When the request is sent.
    const error = await assertThrowsErrorAsync(async () => send(simAws));

    // Then it is refused.
    assertIdentical(error.name, name);
  });
});
