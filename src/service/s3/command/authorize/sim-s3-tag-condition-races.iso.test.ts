import {
  CopyObjectCommand,
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { Readable } from "node:stream";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimS3Object } from "../../object/s3-object.js";
import { simS3BodyToBuffer } from "../../storage/s3-body-buffer.js";
import { MemoryS3BucketStorage } from "../../storage/s3-memory-storage.js";
import type { SimS3 } from "../../sim-s3.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

describe("S3 object tag conditions against a changing Object", () => {
  /** Storage that lets something happen just after a key has been read. */
  class InterruptedStorage extends MemoryS3BucketStorage {
    private interruption: (() => void) | undefined;

    afterNextRead(interruption: () => void): void {
      this.interruption = interruption;
    }

    override async getObject(key: string): Promise<SimS3Object | undefined> {
      const object = await super.getObject(key);
      const interruption = this.interruption;
      this.interruption = undefined;
      interruption?.();

      return object;
    }
  }

  const Key = "scan.pdf";

  async function bucketOn(
    simS3: SimS3,
    storage: MemoryS3BucketStorage,
  ): Promise<string> {
    const Bucket = `scans-${faker.string.uuid()}`;
    await simS3.createBucket(new CreateBucketCommand({ Bucket }));
    const bucket = simS3.getSimBucketByName(Bucket);
    assertNonNullable(bucket);
    bucket.configureSimStorage(storage);

    return Bucket;
  }

  async function cleanOnly(simAws: SimAws): Promise<SimS3RequestOptions> {
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Role-${faker.string.alphanumeric(8)}`,
        actions: ["s3:GetObject", "s3:GetObjectTagging", "s3:PutObjectTagging"],
        resource: "arn:aws:s3:::*",
        condition: { StringEquals: { "s3:ExistingObjectTag/scan": "clean" } },
      },
      simAws,
    );

    return { caller: { kind: "arn", arn: role.Arn } };
  }

  /** A clean Object that a blocked one replaces just after the next read. */
  async function overtaken(): Promise<{
    simS3: SimS3;
    Bucket: string;
    reader: SimS3RequestOptions;
    replaceAfterNextRead: () => void;
  }> {
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const storage = new InterruptedStorage();
    const Bucket = await bucketOn(simS3, storage);
    const staging = new MemoryS3BucketStorage();
    const stagingBucket = await bucketOn(simS3, staging);
    await simS3.putObject(
      new PutObjectCommand({
        Bucket: stagingBucket,
        Key,
        Body: "blocked",
        Tagging: "scan=blocked",
      }),
    );
    const blocked = await staging.getObject(Key);
    assertNonNullable(blocked);
    await simS3.putObject(
      new PutObjectCommand({
        Bucket,
        Key,
        Body: "clean body",
        Tagging: "scan=clean",
      }),
    );

    return {
      simS3,
      Bucket,
      reader: await cleanOnly(simAws),
      replaceAfterNextRead: () => {
        storage.afterNextRead(() => {
          void storage.putObject(blocked);
        });
      },
    };
  }

  it("serves the Object whose tags allowed the read", async () => {
    // Given a clean Object about to be replaced by a blocked one.
    const { simS3, Bucket, reader, replaceAfterNextRead } = await overtaken();

    // When a caller allowed only clean Objects reads it as it is replaced.
    replaceAfterNextRead();
    const read = await simS3.getObject(
      new GetObjectCommand({ Bucket, Key }),
      reader,
    );

    // Then it is given the clean Object, and the next read is refused.
    assertInstanceOf(read.Body, Readable);
    const body = await simS3BodyToBuffer(read.Body);
    assertIdentical(body.toString(), "clean body");
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.getObject(new GetObjectCommand({ Bucket, Key }), reader);
    });
    assertInstanceOf(refused, SimIamAccessDenied);
  });

  it("describes the Object whose tags allowed the request", async () => {
    // Given a clean Object about to be replaced by a blocked one.
    const { simS3, Bucket, reader, replaceAfterNextRead } = await overtaken();

    // When a caller allowed only clean Objects asks about it.
    replaceAfterNextRead();
    const head = await simS3.headObject(
      new HeadObjectCommand({ Bucket, Key }),
      reader,
    );

    // Then the clean Object is described.
    assertIdentical(head.ContentLength, "clean body".length);
  });

  it("reports the tags that allowed the request", async () => {
    // Given a clean Object about to be replaced by a blocked one.
    const { simS3, Bucket, reader, replaceAfterNextRead } = await overtaken();

    // When a caller allowed only clean Objects asks for its tags.
    replaceAfterNextRead();
    const { TagSet } = await simS3.getObjectTagging(
      new GetObjectTaggingCommand({ Bucket, Key }),
      reader,
    );

    // Then they are the clean Object's.
    assertIdentical(TagSet[0]?.Value, "clean");
  });

  it("copies the source whose tags allowed the copy", async () => {
    // Given a clean Object about to be replaced by a blocked one.
    const { simS3, Bucket, replaceAfterNextRead } = await overtaken();

    // When it is copied as it is replaced.
    replaceAfterNextRead();
    await simS3.copyObject(
      new CopyObjectCommand({
        Bucket,
        Key: "copy.pdf",
        CopySource: `${Bucket}/${Key}`,
      }),
    );

    // Then the copy holds what was there when the copy was authorized.
    const copy = await simS3.headObject(
      new HeadObjectCommand({ Bucket, Key: "copy.pdf" }),
    );
    assertIdentical(copy.ContentLength, "clean body".length);
  });

  it("finishes a tag change before the next write to the key", async () => {
    // Given a clean Object, and an upload that starts as its tags are read.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const storage = new InterruptedStorage();
    const Bucket = await bucketOn(simS3, storage);
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Tagging: "scan=clean" }),
    );
    const tagger = await cleanOnly(simAws);
    const upload = Promise.withResolvers<undefined>();
    storage.afterNextRead(() => {
      void (async (): Promise<void> => {
        await simS3.putObject(
          new PutObjectCommand({ Bucket, Key, Body: "newer" }),
        );
        upload.resolve(undefined);
      })();
    });

    // When a caller allowed only clean Objects tags it.
    await simS3.putObjectTagging(
      new PutObjectTaggingCommand({
        Bucket,
        Key,
        Tagging: { TagSet: [{ Key: "scan", Value: "reviewed" }] },
      }),
      tagger,
    );
    await upload.promise;

    // Then the upload lands afterwards, untouched by the tag change.
    const { TagSet } = await simS3.getObjectTagging(
      new GetObjectTaggingCommand({ Bucket, Key }),
    );
    const head = await simS3.headObject(new HeadObjectCommand({ Bucket, Key }));
    assertArrayEmpty(TagSet);
    assertIdentical(head.ContentLength, "newer".length);
  });

  it("tells only an allowed caller that storage failed", async () => {
    // Given a Bucket whose storage cannot be read.
    class UnreadableStorage extends MemoryS3BucketStorage {
      override getObject(): Promise<SimS3Object | undefined> {
        return Promise.reject(new Error("EACCES: permission denied"));
      }
    }
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketOn(simS3, new UnreadableStorage());
    const denied = await cleanOnly(simAws);
    const head = new HeadObjectCommand({ Bucket, Key });

    // When a denied caller and the Account ask about an Object.
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.headObject(head, denied);
    });
    const failed = await assertThrowsErrorAsync(async () => {
      await simS3.headObject(head);
    });

    // Then the denied caller learns nothing of the failure.
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(failed.message, "EACCES: permission denied");
  });
});
