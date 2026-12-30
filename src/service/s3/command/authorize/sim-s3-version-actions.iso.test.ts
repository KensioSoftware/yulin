import { faker } from "@faker-js/faker/locale/en";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateBucketCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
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
import type { SimS3 } from "../../sim-s3.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

/**
 * Real S3 grants the operations on a named version apart from the same
 * operations on the current one.
 */
describe("S3 IAM actions for a named version", () => {
  interface Target {
    readonly Bucket: string;
    readonly Key: string;
    readonly VersionId?: string | undefined;
  }

  async function roleAllowing(
    simAws: SimAws,
    actions: readonly string[],
  ): Promise<SimS3RequestOptions> {
    const RoleName = `reader-${faker.string.uuid()}`;
    const { Role } = await simAws.iam().createRole(
      new CreateRoleCommand({
        RoleName,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { Service: "lambda.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        }),
      }),
    );
    await simAws.iam().putRolePolicy(
      new PutRolePolicyCommand({
        RoleName,
        PolicyName: "Objects",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: { Effect: "Allow", Action: actions, Resource: "*" },
        }),
      }),
    );

    return { caller: { kind: "arn", arn: Role.Arn } };
  }

  async function versionedObject(simS3: SimS3): Promise<Required<Target>> {
    const Bucket = `ledger-${faker.string.uuid()}`;
    const Key = faker.string.uuid();
    await simS3.createBucket(new CreateBucketCommand({ Bucket }));
    await simS3.putBucketVersioning(
      new PutBucketVersioningCommand({
        Bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    const { VersionId } = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Body: faker.lorem.word() }),
    );
    assertNonNullable(VersionId);

    return { Bucket, Key, VersionId };
  }

  const operations: readonly {
    readonly current: string;
    readonly version: string;
    readonly run: (
      simS3: SimS3,
      input: Target,
      options: SimS3RequestOptions,
    ) => Promise<unknown>;
  }[] = [
    {
      current: "s3:GetObject",
      version: "s3:GetObjectVersion",
      run: async (simS3, input, options) =>
        await simS3.getObject({ input }, options),
    },
    {
      current: "s3:GetObject",
      version: "s3:GetObjectVersion",
      run: async (simS3, input, options) =>
        await simS3.headObject({ input }, options),
    },
    {
      current: "s3:GetObjectTagging",
      version: "s3:GetObjectVersionTagging",
      run: async (simS3, input, options) =>
        await simS3.getObjectTagging({ input }, options),
    },
    {
      current: "s3:PutObjectTagging",
      version: "s3:PutObjectVersionTagging",
      run: async (simS3, input, options) =>
        await simS3.putObjectTagging(
          { input: { ...input, Tagging: { TagSet: [] } } },
          options,
        ),
    },
    {
      current: "s3:DeleteObjectTagging",
      version: "s3:DeleteObjectVersionTagging",
      run: async (simS3, input, options) =>
        await simS3.deleteObjectTagging({ input }, options),
    },
    {
      current: "s3:DeleteObject",
      version: "s3:DeleteObjectVersion",
      run: async (simS3, input, options) =>
        await simS3.deleteObject({ input }, options),
    },
  ];

  it.each(operations)(
    "asks for $version once a version is named",
    async ({ current, version, run }) => {
      // Given one Role granted each of the two actions.
      const simAws = new SimAws();
      const simS3 = simAws.s3();
      const target = await versionedObject(simS3);
      const { Bucket, Key } = target;
      const currentOnly = await roleAllowing(simAws, [current]);
      const versionOnly = await roleAllowing(simAws, [version]);

      // When each Role acts on what its action does not cover.
      const named = await assertThrowsErrorAsync(
        async () => await run(simS3, target, currentOnly),
      );
      const unnamed = await assertThrowsErrorAsync(
        async () => await run(simS3, { Bucket, Key }, versionOnly),
      );

      // Then both are refused, and the version's own action allows it.
      assertInstanceOf(named, SimIamAccessDenied);
      assertStringIncludes(named.message, `${version} on resource`);
      assertStringIncludes(unnamed.message, `${current} on resource`);
      await run(simS3, target, versionOnly);
    },
  );

  it("asks for s3:GetObject to delete on an ETag, and not on any", async () => {
    // Given a Role that may only delete.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const { Bucket, Key } = await versionedObject(simS3);
    const deleter = await roleAllowing(simAws, ["s3:DeleteObject"]);

    // When it deletes on condition of an ETag.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simS3.deleteObject(
          { input: { Bucket, Key, IfMatch: '"abc"' } },
          deleter,
        ),
    );

    // Then it needs to read the Object too, and deleting any Object does not.
    assertStringIncludes(error.message, "s3:GetObject on resource");
    await simS3.deleteObject({ input: { Bucket, Key, IfMatch: "*" } }, deleter);
  });

  it("hides a missing key from a HEAD that may not list", async () => {
    // Given two Roles, one of them allowed to list the Bucket.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const { Bucket } = await versionedObject(simS3);
    const input = { Bucket, Key: faker.string.uuid() };
    const reader = await roleAllowing(simAws, ["s3:GetObject"]);
    const lister = await roleAllowing(simAws, [
      "s3:GetObject",
      "s3:ListBucket",
    ]);

    // When each asks about a key that is not there.
    const refused = await assertThrowsErrorAsync(
      async () => await simS3.headObject({ input }, reader),
    );
    const missing = await assertThrowsErrorAsync(
      async () => await simS3.headObject({ input }, lister),
    );

    // Then only the one that may list learns that it is missing.
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(missing.name, "NotFound");
  });
});
