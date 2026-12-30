import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
  simCfSiteRequest,
} from "../../../../../test/cloudfront/site-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simCfManagedCachePolicyIds } from "../../cache-policy/sim-cf-managed-cache-policies.js";

describe("The validators a CloudFront S3 Origin serves an Object with", () => {
  /**
   * A Distribution caching what a Bucket holds.
   */
  async function cachingSite(
    simAws: SimAws,
    bucketName: string,
  ): Promise<string> {
    await simCfSiteBucket(simAws, bucketName, {});

    return await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        DefaultCacheBehavior: {
          TargetOriginId: "site-origin",
          ViewerProtocolPolicy: "allow-all",
          CachePolicyId: simCfManagedCachePolicyIds.cachingOptimized,
        },
      }),
    );
  }

  it("compares a viewer's date with the instant the Object was written", async () => {
    // Given an Object written at a simulated time ahead of the host's.
    const simAws = new SimAws();
    const bucketName = `site-${faker.string.uuid()}`;
    const distributionId = await cachingSite(simAws, bucketName);
    await simAws.clock().advanceBy({ days: 30 });
    const dayBefore = new Date(simAws.clock().now().getTime() - 86_400_000);
    await simAws.s3().putObject(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: "page.html",
        Body: faker.lorem.sentence(),
      }),
    );
    await simCfSiteRequest(simAws, distributionId, "/page.html");

    // When a viewer holding a copy from the day before asks for it.
    const response = await simCfSiteRequest(
      simAws,
      distributionId,
      "/page.html",
      { headers: { "if-modified-since": dayBefore.toUTCString() } },
    );

    // Then the cached Object is newer than that copy, and is sent.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(response.headers.get("x-cache"), "Hit from cloudfront");
  });

  it("serves an Object uploaded in parts with the ETag S3 gave it", async () => {
    // Given an Object uploaded in parts.
    const simAws = new SimAws();
    const bucketName = `site-${faker.string.uuid()}`;
    const distributionId = await cachingSite(simAws, bucketName);
    const simS3 = simAws.s3();
    const target = { Bucket: bucketName, Key: "video.mp4" };
    const { UploadId: uploadId } = await simS3.createMultipartUpload(
      new CreateMultipartUploadCommand(target),
    );
    assertNonNullable(uploadId);
    const { ETag: partETag } = await simS3.uploadPart(
      new UploadPartCommand({
        ...target,
        UploadId: uploadId,
        PartNumber: 1,
        Body: faker.lorem.paragraph(),
      }),
    );
    await simS3.completeMultipartUpload(
      new CompleteMultipartUploadCommand({
        ...target,
        UploadId: uploadId,
        MultipartUpload: { Parts: [{ PartNumber: 1, ETag: partETag }] },
      }),
    );

    // When a viewer asks the Distribution for it.
    const response = await simCfSiteRequest(
      simAws,
      distributionId,
      "/video.mp4",
    );

    // Then its ETag is the one a read of the Bucket reports.
    const { ETag: storedETag } = await simS3.getObject(
      new GetObjectCommand(target),
    );
    assertNonNullable(storedETag);
    assertIdentical(response.headers.get("etag"), storedETag);
  });
});
