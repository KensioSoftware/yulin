import {
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  GetObjectTaggingCommand,
  ListMultipartUploadsCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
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

describe("S3 write header IAM condition keys", () => {
  async function bucketIn(simAws: SimAws): Promise<string> {
    const Bucket = `ledger-${faker.string.uuid()}`;
    await simAws.s3().createBucket(new CreateBucketCommand({ Bucket }));

    return Bucket;
  }

  async function writerWhere(
    simAws: SimAws,
    condition: SimIamPolicyDocumentCondition | undefined,
    actions: readonly string[] = ["s3:PutObject", "s3:GetObject"],
  ): Promise<SimS3RequestOptions> {
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Writer-${faker.string.alphanumeric(8)}`,
        actions,
        resource: "arn:aws:s3:::*",
        condition,
      },
      simAws,
    );

    return { caller: { kind: "arn", arn: role.Arn } };
  }

  it("requires the encryption header a policy asks for", async () => {
    // Given a Role allowed only writes that state SSE-KMS.
    const simAws = new SimAws();
    const Bucket = await bucketIn(simAws);
    const writer = await writerWhere(simAws, {
      StringEquals: { "s3:x-amz-server-side-encryption": "aws:kms" },
    });
    const put = async (
      ServerSideEncryption?: "AES256" | "aws:kms",
    ): Promise<void> => {
      await simAws
        .s3()
        .putObject(
          new PutObjectCommand({ Bucket, Key: "a", ServerSideEncryption }),
          writer,
        );
    };

    // When it states the header, it is allowed.
    await put("aws:kms");

    // Then another algorithm, or no header at all, is refused.
    assertInstanceOf(
      await assertThrowsErrorAsync(async () => {
        await put("AES256");
      }),
      SimIamAccessDenied,
    );
    assertInstanceOf(
      await assertThrowsErrorAsync(async () => {
        await put();
      }),
      SimIamAccessDenied,
    );
  });

  it("requires conditional writes, and lets the parts of an upload through", async () => {
    // Given a Role whose Object creations have to state If-None-Match. The
    // parts of an upload cannot, and are told apart by the creation key.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    const Key = `${faker.string.uuid()}.bin`;
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Writer-${faker.string.alphanumeric(8)}`,
        actions: ["s3:PutObject"],
        resource: "arn:aws:s3:::*",
      },
      simAws,
    );
    const writer = { caller: { kind: "arn", arn: role.Arn } } as const;
    await simS3.putBucketPolicy({
      input: {
        Bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Deny",
            Principal: { AWS: role.Arn },
            Action: "s3:PutObject",
            Resource: `arn:aws:s3:::${Bucket}/*`,
            Condition: {
              Null: { "s3:if-none-match": "true" },
              Bool: { "s3:ObjectCreationOperation": "true" },
            },
          },
        }),
      },
    });

    // When it puts without the header, it is refused.
    const refusedPut = await assertThrowsErrorAsync(async () => {
      await simS3.putObject(new PutObjectCommand({ Bucket, Key }), writer);
    });
    assertInstanceOf(refusedPut, SimIamAccessDenied);

    // And when it uploads in parts, only the completion needs the header.
    const { UploadId } = await simS3.createMultipartUpload(
      new CreateMultipartUploadCommand({ Bucket, Key }),
      writer,
    );
    const { ETag } = await simS3.uploadPart(
      new UploadPartCommand({
        Bucket,
        Key,
        UploadId,
        PartNumber: 1,
        Body: faker.lorem.sentence(),
      }),
      writer,
    );
    const completion = {
      Bucket,
      Key,
      UploadId,
      MultipartUpload: { Parts: [{ PartNumber: 1, ETag }] },
    };
    const refusedCompletion = await assertThrowsErrorAsync(async () => {
      await simS3.completeMultipartUpload(
        new CompleteMultipartUploadCommand(completion),
        writer,
      );
    });

    // Then the completion stating it succeeds.
    assertInstanceOf(refusedCompletion, SimIamAccessDenied);
    await simS3.completeMultipartUpload(
      new CompleteMultipartUploadCommand({ ...completion, IfNoneMatch: "*" }),
      writer,
    );
  });

  it("restricts a copy to one source", async () => {
    // Given a Role that may only write by copying from the templates folder.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: "templates/a.txt" }),
    );
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: "drafts/a.txt" }),
    );
    const reads = await writerWhere(simAws, undefined, ["s3:GetObject"]);
    const role = reads.caller?.kind === "arn" ? reads.caller.arn : "";
    await simS3.putBucketPolicy({
      input: {
        Bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { AWS: role },
            Action: "s3:PutObject",
            Resource: `arn:aws:s3:::${Bucket}/*`,
            Condition: {
              StringLike: {
                "s3:x-amz-copy-source": `${Bucket}/templates/*`,
              },
            },
          },
        }),
      },
    });
    const copyFrom = async (Key: string): Promise<void> => {
      await simS3.copyObject(
        new CopyObjectCommand({
          Bucket,
          Key: "out.txt",
          CopySource: `${Bucket}/${Key}`,
        }),
        reads,
      );
    };

    // When it copies a template, it is allowed.
    await copyFrom("templates/a.txt");

    // Then a copy of anything else is refused.
    assertInstanceOf(
      await assertThrowsErrorAsync(async () => {
        await copyFrom("drafts/a.txt");
      }),
      SimIamAccessDenied,
    );
  });

  it("grants a listing of uploads by an action of its own", async () => {
    // Given a Role that may list a Bucket's uploads, and one that may write.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    const lister = await writerWhere(simAws, undefined, [
      "s3:ListBucketMultipartUploads",
    ]);
    const writer = await writerWhere(simAws, undefined);
    await simS3.createMultipartUpload(
      new CreateMultipartUploadCommand({ Bucket, Key: "large.iso" }),
    );

    // When each asks for the uploads in progress.
    const listed = await simS3.listMultipartUploads(
      new ListMultipartUploadsCommand({ Bucket }),
      lister,
    );
    const refused = await assertThrowsErrorAsync(async () => {
      await simS3.listMultipartUploads(
        new ListMultipartUploadsCommand({ Bucket }),
        writer,
      );
    });

    // Then the write permission is not enough.
    assertArrayLength(listed.Uploads ?? [], 1);
    assertInstanceOf(refused, SimIamAccessDenied);
  });

  it("supplies a copy's headers to the decision on the tags it carries", async () => {
    // Given a tagged Object, and a Role whose writes must state SSE-KMS.
    const simAws = new SimAws();
    const simS3 = simAws.s3();
    const Bucket = await bucketIn(simAws);
    await simS3.putObject(
      new PutObjectCommand({ Bucket, Key: "a.csv", Tagging: "year=2026" }),
    );
    const bucketArn = `arn:aws:s3:::${Bucket}`;
    const role = await simIamRoleWithPolicyFactory.make(
      {
        roleName: `Copier-${faker.string.alphanumeric(8)}`,
        actions: ["s3:GetObject", "s3:GetObjectTagging"],
        resource: `${bucketArn}/*`,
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
            Action: ["s3:PutObject", "s3:PutObjectTagging"],
            Resource: `${bucketArn}/*`,
            Condition: {
              StringEquals: { "s3:x-amz-server-side-encryption": "aws:kms" },
            },
          },
        }),
      }),
    );

    // When it copies the Object with its tags, stating SSE-KMS.
    await simS3.copyObject(
      new CopyObjectCommand({
        Bucket,
        Key: "b.csv",
        CopySource: `${Bucket}/a.csv`,
        ServerSideEncryption: "aws:kms",
      }),
      { caller: { kind: "arn", arn: role.Arn } },
    );

    // Then the tags are carried across.
    const { TagSet } = await simS3.getObjectTagging(
      new GetObjectTaggingCommand({ Bucket, Key: "b.csv" }),
    );
    assertIdentical(TagSet[0]?.Value, "2026");
  });
});
