import { faker } from "@faker-js/faker/locale/en";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { afterAll, beforeAll, describe, it } from "vitest";

import { SimAwsLocalServer } from "../../../../serve/index.js";
import { SimAws } from "../../../aws/sim-aws.js";

/**
 * Versions and conditions travel in the query string and the headers of a
 * request. These cover what the SDK sends and reads back.
 */
describe("Serving simulated S3 versions and conditions", () => {
  const simAws = new SimAws();
  const srv = new SimAwsLocalServer({ simAws });
  const Bucket = `served-${faker.string.uuid()}`;

  let client: S3Client;

  beforeAll(async () => {
    await srv.listen();
    client = await srvClient();
    await simAws.s3().createBucket({ input: { Bucket } });
    await simAws.s3().putBucketVersioning({
      input: { Bucket, VersioningConfiguration: { Status: "Enabled" } },
    });
  });

  afterAll(async () => {
    await srv.close();
  });

  /**
   * An S3 client signing as a User allowed to do anything.
   */
  async function srvClient(): Promise<S3Client> {
    const simIam = simAws.iam();
    await simIam.createUser({ input: { UserName: "archivist" } });
    await simIam.putUserPolicy({
      input: {
        UserName: "archivist",
        PolicyName: "served",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: { Effect: "Allow", Action: "*", Resource: "*" },
        }),
      },
    });
    const { AccessKey } = await simIam.createAccessKey({
      input: { UserName: "archivist" },
    });
    assertNonNullable(AccessKey.AccessKeyId);
    assertNonNullable(AccessKey.SecretAccessKey);

    return new S3Client({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${srv.port}`,
      forcePathStyle: true,
      credentials: {
        accessKeyId: AccessKey.AccessKeyId,
        secretAccessKey: AccessKey.SecretAccessKey,
      },
    });
  }

  it("reads and removes the version a request names", async () => {
    // Given a key written twice through the endpoint.
    const Key = faker.string.uuid();
    const first = await client.send(
      new PutObjectCommand({ Bucket, Key, Body: "first" }),
    );
    const second = await client.send(
      new PutObjectCommand({ Bucket, Key, Body: "second" }),
    );
    assertNonNullable(first.VersionId);
    assertIdentical(first.ServerSideEncryption, "AES256");

    // When the first is read by its version id and the second removed by its.
    const read = await client.send(
      new GetObjectCommand({ Bucket, Key, VersionId: first.VersionId }),
    );
    const removed = await client.send(
      new DeleteObjectCommand({ Bucket, Key, VersionId: second.VersionId }),
    );

    // Then each response names its version, and the first is current again.
    assertIdentical(await read.Body?.transformToString(), "first");
    assertIdentical(read.VersionId, first.VersionId);
    assertIdentical(removed.VersionId, second.VersionId);
    const head = await client.send(new HeadObjectCommand({ Bucket, Key }));
    assertIdentical(head.VersionId, first.VersionId);
  });

  it("reports the markers a batch wrote and removed", async () => {
    // Given an Object.
    const Key = faker.string.uuid();
    await client.send(new PutObjectCommand({ Bucket, Key, Body: "kept" }));

    // When a batch deletes it, and another removes the marker that left.
    const deleted = await client.send(
      new DeleteObjectsCommand({ Bucket, Delete: { Objects: [{ Key }] } }),
    );
    const VersionId = deleted.Deleted?.[0]?.DeleteMarkerVersionId;
    assertNonNullable(VersionId);
    const restored = await client.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: [{ Key, VersionId }] },
      }),
    );

    // Then the marker is reported both times, and the Object is back.
    assertTrue(deleted.Deleted?.[0]?.DeleteMarker);
    assertIdentical(restored.Deleted?.[0]?.VersionId, VersionId);
    await client.send(new HeadObjectCommand({ Bucket, Key }));
  });

  it("raises an unchanged Object the way the simulator does", async () => {
    // Given an Object the client already holds.
    const Key = faker.string.uuid();
    const { ETag } = await client.send(
      new PutObjectCommand({ Bucket, Key, Body: "held" }),
    );
    const command = new GetObjectCommand({ Bucket, Key, IfNoneMatch: ETag });

    // When it is read again through the endpoint and in process.
    const served = await assertThrowsErrorAsync(
      async () => await client.send(command),
    );
    const inProcess = await assertThrowsErrorAsync(
      async () => await simAws.s3().getObject(command),
    );

    // Then both raise the same error.
    assertIdentical(inProcess.name, served.name);
  });

  it("answers a conditional presigned URL with 304 and no body", async () => {
    // Given a presigned URL for an Object, and the ETag of an earlier read.
    const Key = faker.string.uuid();
    await client.send(
      new PutObjectCommand({
        Bucket,
        Key,
        Body: "held",
        CacheControl: "max-age=60",
        ContentLanguage: "en",
        Expires: new Date("2031-02-03T04:05:06Z"),
      }),
    );
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket, Key }),
    );
    const first = await fetch(url);
    const etag = first.headers.get("etag");
    assertNonNullable(etag);

    // When it is fetched again with that ETag.
    const response = await fetch(url, { headers: { "if-none-match": etag } });

    // Then the body is left out, and the validators and cache headers are sent.
    assertResponseStatus(response, 304);
    assertIdentical(await response.text(), "");
    assertIdentical(response.headers.get("etag"), etag);
    assertNonNullable(response.headers.get("last-modified"));
    assertIdentical(response.headers.get("cache-control"), "max-age=60");
    assertIdentical(
      response.headers.get("expires"),
      "Mon, 03 Feb 2031 04:05:06 GMT",
    );
    assertIdentical(response.headers.get("content-language"), null);
  });
});
