import { faker } from "@faker-js/faker/locale/en";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
} from "@aws-sdk/client-s3";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import type { SimS3 } from "../../sim-s3.js";

describe("Deleting versions with S3 DeleteObjectsCommand", () => {
  async function versionedBucket(simS3: SimS3): Promise<string> {
    const Bucket = `history-${faker.string.uuid()}`;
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
    const { VersionId } = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Body: faker.lorem.sentence() }),
    );
    assertNonNullable(VersionId);

    return VersionId;
  }

  it("empties a versioned Bucket from its version listing", async () => {
    // Given a key with a version and a delete marker over it.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    const Key = faker.string.uuid();
    const versionId = await write(simS3, Bucket, Key);
    const { VersionId: markerId } = await simS3.deleteObject(
      new DeleteObjectCommand({ Bucket, Key }),
    );

    // When both are named in one batch.
    const output = await simS3.deleteObjects(
      new DeleteObjectsCommand({
        Bucket,
        Delete: {
          Objects: [
            { Key, VersionId: versionId },
            { Key, VersionId: markerId },
          ],
        },
      }),
    );

    // Then nothing is left, and each is reported by the version that went.
    const left = await simS3.listObjectVersions(
      new ListObjectVersionsCommand({ Bucket }),
    );
    assertArrayEmpty(left.Versions ?? []);
    assertArrayEmpty(left.DeleteMarkers ?? []);

    const [object, marker] = output.Deleted ?? [];
    assertIdentical(object?.VersionId, versionId);
    assertUndefined(object.DeleteMarker);
    assertIdentical(marker?.VersionId, markerId);
    assertTrue(marker?.DeleteMarker);
    assertIdentical(marker.DeleteMarkerVersionId, markerId);
  });

  it("removes a retained version only with the governance bypass", async () => {
    // Given a version under governance retention.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    await simS3.putObjectLockConfiguration({
      input: {
        Bucket,
        ObjectLockConfiguration: { ObjectLockEnabled: "Enabled" },
      },
    });
    const Key = faker.string.uuid();
    const VersionId = await write(simS3, Bucket, Key);
    await simS3.putObjectRetention(
      new PutObjectRetentionCommand({
        Bucket,
        Key,
        VersionId,
        Retention: {
          Mode: "GOVERNANCE",
          RetainUntilDate: faker.date.future({ years: 5 }),
        },
      }),
    );
    const input = { Bucket, Delete: { Objects: [{ Key, VersionId }] } };

    // When a batch names it without the bypass and then with it.
    const refused = await simS3.deleteObjects(new DeleteObjectsCommand(input));
    const bypassed = await simS3.deleteObjects(
      new DeleteObjectsCommand({ ...input, BypassGovernanceRetention: true }),
    );

    // Then the first reports the version it could not remove.
    assertIdentical(refused.Errors?.[0]?.Code, "AccessDenied");
    assertIdentical(refused.Errors[0].VersionId, VersionId);
    assertArrayLength(bypassed.Deleted ?? [], 1);
  });

  it("leaves the other versions of the key readable", async () => {
    // Given a key written twice.
    const simS3 = new SimAws().s3();
    const Bucket = await versionedBucket(simS3);
    const Key = faker.string.uuid();
    const first = await write(simS3, Bucket, Key);
    const second = await write(simS3, Bucket, Key);

    // When the batch removes the current version.
    await simS3.deleteObjects(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: [{ Key, VersionId: second }] },
      }),
    );

    // Then the earlier one is current again.
    const read = await simS3.getObject(new GetObjectCommand({ Bucket, Key }));
    assertIdentical(read.VersionId, first);
  });
});
