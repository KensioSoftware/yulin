import {
  CopyObjectCommand,
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import type { SimIamPolicyDocumentCondition } from "../../../iam/policy/sim-iam-policy.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

describe("S3 object tag IAM condition keys", () => {
  async function bucketIn(simAws: SimAws): Promise<string> {
    const Bucket = `records-${faker.string.uuid()}`;
    await simAws.s3().createBucket(new CreateBucketCommand({ Bucket }));

    return Bucket;
  }

  async function roleAllowed(
    simAws: SimAws,
    actions: readonly string[],
    condition?: SimIamPolicyDocumentCondition,
  ): Promise<SimS3RequestOptions> {
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Role-${faker.string.alphanumeric(8)}`,
        actions,
        resource: "arn:aws:s3:::*",
        condition,
      },
      simAws,
    );

    return { caller: { kind: "arn", arn: role.Arn } };
  }

  it("lets a caller read only the Objects carrying a tag", async () => {
    // Given one Object tagged as scanned and one still waiting.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: "safe.pdf", Tagging: "scan=clean" }),
    );
    await simS3.putObject(new PutObjectCommand({ Bucket, Key: "new.pdf" }));

    // And a Role granted reads of scanned Objects.
    const reader = await roleAllowed(simAws, ["s3:GetObject"], {
      StringEquals: { "s3:ExistingObjectTag/scan": "clean" },
    });

    // When it reads both.
    await simS3.headObject(
      new HeadObjectCommand({ Bucket, Key: "safe.pdf" }),
      reader,
    );
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.getObject(
        new GetObjectCommand({ Bucket, Key: "new.pdf" }),
        reader,
      );
    });

    // Then only the scanned one comes back.
    assertInstanceOf(refused, SimIamAccessDenied);
  });

  it("decides a read of a version on that version's tags", async () => {
    // Given an Object whose first version was public and whose second is not.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    await simS3.putBucketVersioning(
      new PutBucketVersioningCommand({
        Bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    const Key = "notice.txt";
    const first = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Tagging: "audience=public" }),
    );
    const second = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Tagging: "audience=staff" }),
    );

    // And a Role granted reads of public versions, and of their tags.
    const reader = await roleAllowed(
      simAws,
      ["s3:GetObjectVersion", "s3:GetObjectVersionTagging"],
      { StringEquals: { "s3:ExistingObjectTag/audience": "public" } },
    );

    // When it asks for each version's tags.
    const read = await simS3.getObjectTagging(
      new GetObjectTaggingCommand({ Bucket, Key, VersionId: first.VersionId }),
      reader,
    );
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.getObjectTagging(
        new GetObjectTaggingCommand({
          Bucket,
          Key,
          VersionId: second.VersionId,
        }),
        reader,
      );
    });

    // And reads each version.
    const head = await simS3.headObject(
      new HeadObjectCommand({ Bucket, Key, VersionId: first.VersionId }),
      reader,
    );
    const unread = await assertThrowsErrorAsync(async () => {
      await simS3.getObject(
        new GetObjectCommand({ Bucket, Key, VersionId: second.VersionId }),
        reader,
      );
    });

    // Then only the public version answers.
    assertIdentical(read.TagSet[0]?.Value, "public");
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(head.VersionId, first.VersionId);
    assertInstanceOf(unread, SimIamAccessDenied);
  });

  it("holds a version that was never issued to the same decision", async () => {
    // Given a Role granted reads of tagged Objects.
    const simAws = new SimAws();
    const Bucket = await bucketIn(simAws);
    const reader = await roleAllowed(simAws, ["s3:GetObjectVersion"], {
      StringEquals: { "s3:ExistingObjectTag/scan": "clean" },
    });

    // When it reads a version the Bucket never issued.
    const refused = await assertThrowsErrorAsync(async () => {
      await simAws.s3().getObject(
        new GetObjectCommand({
          Bucket,
          Key: "gone.pdf",
          VersionId: faker.string.alphanumeric(32),
        }),
        reader,
      );
    });

    // Then it is refused before learning the version is unknown.
    assertInstanceOf(refused, SimIamAccessDenied);
  });

  it("restricts the tags a caller may put on an Object", async () => {
    // Given a Role that may tag Objects for one project, under one tag key.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    const Key = "plan.md";
    await simS3.putObject(new PutObjectCommand({ Bucket, Key }));
    const tagger = await roleAllowed(simAws, ["s3:PutObjectTagging"], {
      StringEquals: { "s3:RequestObjectTag/project": "atlas" },
      "ForAllValues:StringEquals": { "s3:RequestObjectTagKeys": ["project"] },
    });
    const tagWith = async (
      ...TagSet: { Key: string; Value: string }[]
    ): Promise<void> => {
      await simS3.putObjectTagging(
        new PutObjectTaggingCommand({ Bucket, Key, Tagging: { TagSet } }),
        tagger,
      );
    };

    // When it tags for that project.
    await tagWith({ Key: "project", Value: "atlas" });

    // Then another project, or another key beside it, is refused.
    const project = await assertThrowsErrorAsync(async () => {
      await tagWith({ Key: "project", Value: "borealis" });
    });
    const extra = await assertThrowsErrorAsync(async () => {
      await tagWith(
        { Key: "project", Value: "atlas" },
        { Key: "owner", Value: faker.string.alpha(8) },
      );
    });
    assertInstanceOf(project, SimIamAccessDenied);
    assertInstanceOf(extra, SimIamAccessDenied);
  });

  it("asks for s3:PutObjectTagging on a write carrying tags", async () => {
    // Given a Role that may put Objects and nothing else.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    const writer = await roleAllowed(simAws, ["s3:PutObject"]);
    const Key = "upload.bin";

    // When it writes an untagged Object, and then a tagged one.
    await simS3.putObject(new PutObjectCommand({ Bucket, Key }), writer);
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.putObject(
        new PutObjectCommand({ Bucket, Key, Tagging: "scan=clean" }),
        writer,
      );
    });

    // Then the tagged write is refused.
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(refused.action, "s3:PutObjectTagging");
  });

  it("asks a copy for the tagging actions where the source has tags", async () => {
    // Given a tagged Object, and a Role that may only read and write Objects.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: "a.txt", Tagging: "scan=clean" }),
    );
    const plain = ["s3:GetObject", "s3:PutObject"];
    const copier = await roleAllowed(simAws, plain);
    const taggingCopier = await roleAllowed(simAws, [
      ...plain,
      "s3:GetObjectTagging",
      "s3:PutObjectTagging",
    ]);
    const copy = {
      Bucket,
      Key: "b.txt",
      CopySource: `${Bucket}/a.txt`,
    };

    // When it copies the Object with its tags.
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.copyObject(new CopyObjectCommand(copy), copier);
    });

    // Then the copy is refused, until the tags are left behind or granted.
    assertInstanceOf(refused, SimIamAccessDenied);
    assertIdentical(refused.action, "s3:GetObjectTagging");
    await simS3.copyObject(
      new CopyObjectCommand({ ...copy, TaggingDirective: "REPLACE" }),
      copier,
    );
    await simS3.copyObject(new CopyObjectCommand(copy), taggingCopier);
    const tags = await simS3.getObjectTagging(
      new GetObjectTaggingCommand({ Bucket, Key: "b.txt" }),
    );
    assertIdentical(tags.TagSet[0]?.Key, "scan");
  });
});
