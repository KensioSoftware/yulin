import { faker } from "@faker-js/faker/locale/en";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  PutBucketPolicyCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimS3 } from "../../sim-s3.js";

describe("Conditional deletes of a simulated S3 Object", () => {
  async function versionedBucket(simS3: SimS3): Promise<string> {
    const Bucket = `drafts-${faker.string.uuid()}`;
    await simS3.createBucket(new CreateBucketCommand({ Bucket }));
    await simS3.putBucketVersioning(
      new PutBucketVersioningCommand({
        Bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );

    return Bucket;
  }

  async function write(
    simS3: SimS3,
    Bucket: string,
    Key: string,
  ): Promise<string> {
    const { ETag } = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Body: faker.lorem.sentence() }),
    );
    assertNonNullable(ETag);

    return ETag;
  }

  it("deletes the Object the ETag names and spares a newer one", async () => {
    // Given an Object overwritten after its ETag was read.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    const Key = faker.string.uuid();
    const stale = await write(simS3, Bucket, Key);
    const current = await write(simS3, Bucket, Key);

    // When a delete names the ETag of the earlier write.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simS3.deleteObject(
          new DeleteObjectCommand({ Bucket, Key, IfMatch: stale }),
        ),
    );

    // Then it is refused, and the Object is still there to delete by its own.
    assertIdentical(error.name, "PreconditionFailed");
    const deleted = await simS3.deleteObject(
      new DeleteObjectCommand({ Bucket, Key, IfMatch: current }),
    );
    assertTrue(deleted.DeleteMarker);
  });

  it("tells a deleted key from one that never held anything", async () => {
    // Given a key already behind a delete marker.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    const Key = faker.string.uuid();
    await write(simS3, Bucket, Key);
    await simS3.deleteObject(new DeleteObjectCommand({ Bucket, Key }));

    // When it and an unused key are each deleted on condition they exist.
    const marked = await assertThrowsErrorAsync(
      async () =>
        await simS3.deleteObject(
          new DeleteObjectCommand({ Bucket, Key, IfMatch: "*" }),
        ),
    );
    const unused = await assertThrowsErrorAsync(
      async () =>
        await simS3.deleteObject(
          new DeleteObjectCommand({ Bucket, Key: `${Key}-x`, IfMatch: "*" }),
        ),
    );

    // Then the two are refused differently.
    assertIdentical(marked.name, "PreconditionFailed");
    assertIdentical(unused.name, "NoSuchKey");
  });

  it("takes a padded wildcard without asking for a read", async () => {
    // Given a Role allowed to delete Objects and not to read them.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await versionedBucket(simS3);
    const [single, batched] = [faker.string.uuid(), faker.string.uuid()];
    await write(simS3, Bucket, single);
    await write(simS3, Bucket, batched);
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Cleaner-${faker.string.alphanumeric(8)}`,
        actions: ["s3:DeleteObject"],
        resource: "arn:aws:s3:::*",
      },
      simAws,
    );
    const cleaner = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it deletes on condition that the keys hold anything.
    const deleted = await simS3.deleteObject(
      new DeleteObjectCommand({ Bucket, Key: single, IfMatch: " * " }),
      cleaner,
    );
    const batch = await simS3.deleteObjects(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: [{ Key: batched, ETag: " * " }] },
      }),
      cleaner,
    );

    // Then both go.
    assertTrue(deleted.DeleteMarker);
    assertIdentical(batch.Deleted?.[0]?.Key, batched);
  });

  it("decides the read an ETag needs on the Object's tags", async () => {
    // Given an Object tagged as scanned and one without the tag.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await versionedBucket(simS3);
    const [scanned, waiting] = [faker.string.uuid(), faker.string.uuid()];
    const { ETag: scannedETag } = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: scanned, Tagging: "scan=clean" }),
    );
    const waitingETag = await write(simS3, Bucket, waiting);

    // And a Role allowed to delete either, and to read scanned Objects.
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Cleaner-${faker.string.alphanumeric(8)}`,
        actions: ["s3:GetObject"],
        resource: "arn:aws:s3:::*",
        condition: { StringEquals: { "s3:ExistingObjectTag/scan": "clean" } },
      },
      simAws,
    );
    await simS3.putBucketPolicy(
      new PutBucketPolicyCommand({
        Bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { AWS: role.Arn },
            Action: "s3:DeleteObject",
            Resource: `arn:aws:s3:::${Bucket}/*`,
          },
        }),
      }),
    );
    const cleaner = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it deletes each by its ETag.
    const deleted = await simS3.deleteObject(
      new DeleteObjectCommand({ Bucket, Key: scanned, IfMatch: scannedETag }),
      cleaner,
    );
    const refused = await assertThrowsErrorAsync(
      async () =>
        await simS3.deleteObject(
          new DeleteObjectCommand({
            Bucket,
            Key: waiting,
            IfMatch: waitingETag,
          }),
          cleaner,
        ),
    );

    // Then the scanned one goes, and the other is refused for want of a read.
    assertTrue(deleted.DeleteMarker);
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(refused.action, "s3:GetObject");
  });

  it("applies an ETag to its own Object of a batch", async () => {
    // Given two Objects, one of them overwritten since its ETag was read.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    const [kept, removed] = [faker.string.uuid(), faker.string.uuid()];
    const stale = await write(simS3, Bucket, kept);
    await write(simS3, Bucket, kept);
    const current = await write(simS3, Bucket, removed);

    // When both are deleted on the ETags that were read.
    const output = await simS3.deleteObjects(
      new DeleteObjectsCommand({
        Bucket,
        Delete: {
          Objects: [
            { Key: kept, ETag: stale },
            { Key: removed, ETag: current },
          ],
        },
      }),
    );

    // Then only the unchanged one goes.
    assertArrayLength(output.Deleted ?? [], 1);
    assertIdentical(output.Deleted?.[0]?.Key, removed);
    assertIdentical(output.Errors?.[0]?.Key, kept);
    assertIdentical(output.Errors[0].Code, "PreconditionFailed");
    await simS3.getObject(new GetObjectCommand({ Bucket, Key: kept }));
  });
});
