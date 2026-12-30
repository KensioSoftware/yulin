import {
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  ListMultipartUploadsCommand,
  ListObjectsCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker";
import { assertArrayEquals, assertFalse } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimS3 } from "../sim-s3.js";

describe("The order simulated S3 lists Object keys in", () => {
  // S3 lists keys in UTF-8 byte order. U+20000 is stored in UTF-16 as a
  // surrogate pair starting 0xD840, so comparing JavaScript strings would put
  // it before U+FB00.
  const ordered = [
    "Z",
    "a",
    "a\u{FB00}",
    "a\u{20000}",
    "\u{FB00}",
    "\u{20000}",
  ];
  const written = ordered.toReversed();

  async function makeBucket(simS3: SimS3): Promise<string> {
    const bucketName = `keys-${faker.string.uuid()}`;
    await simS3.createBucket(new CreateBucketCommand({ Bucket: bucketName }));

    return bucketName;
  }

  async function putKeys(
    simS3: SimS3,
    bucketName: string,
    keys: readonly string[],
  ): Promise<void> {
    for (const key of keys) {
      // eslint-disable-next-line no-await-in-loop -- written out of order on purpose
      await simS3.putObject(
        new PutObjectCommand({ Bucket: bucketName, Key: key, Body: key }),
      );
    }
  }

  function keysOf(
    listed: readonly { readonly Key?: string | undefined }[] | undefined,
  ): (string | undefined)[] {
    return (listed ?? []).map((entry) => entry.Key);
  }

  function prefixesOf(
    listed: readonly { readonly Prefix?: string | undefined }[] | undefined,
  ): (string | undefined)[] {
    return (listed ?? []).map((entry) => entry.Prefix);
  }

  it("lists keys by their UTF-8 bytes", async () => {
    // Given a Bucket whose keys sort differently as UTF-16 and as UTF-8.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    await putKeys(simS3, Bucket, written);

    // When either version of the operation lists it.
    const first = await simS3.listObjects(new ListObjectsCommand({ Bucket }));
    const second = await simS3.listObjectsV2(
      new ListObjectsV2Command({ Bucket }),
    );

    // Then the keys come back in UTF-8 order.
    assertArrayEquals(keysOf(first.Contents), ordered);
    assertArrayEquals(keysOf(second.Contents), ordered);
  });

  it.each(ordered.map((key, at) => ({ key, after: ordered.slice(at + 1) })))(
    "resumes after $key with the keys that sort after it",
    async ({ key, after }) => {
      // Given a Bucket whose keys sort differently as UTF-16 and as UTF-8.
      const simS3 = new SimS3();
      const Bucket = await makeBucket(simS3);
      await putKeys(simS3, Bucket, written);

      // When each listing is told to start after one of them.
      const byMarker = await simS3.listObjects(
        new ListObjectsCommand({ Bucket, Marker: key }),
      );
      const byStartAfter = await simS3.listObjectsV2(
        new ListObjectsV2Command({ Bucket, StartAfter: key }),
      );
      const byKeyMarker = await simS3.listObjectVersions(
        new ListObjectVersionsCommand({ Bucket, KeyMarker: key }),
      );

      // Then exactly the keys after it in UTF-8 order are listed.
      assertArrayEquals(keysOf(byMarker.Contents), after);
      assertArrayEquals(keysOf(byStartAfter.Contents), after);
      assertArrayEquals(keysOf(byKeyMarker.Versions), after);
    },
  );

  it("starts after a key the Bucket does not hold", async () => {
    // Given keys either side of the surrogate range.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    await putKeys(simS3, Bucket, written);

    // When a listing starts after an absent key that sorts between them.
    const output = await simS3.listObjectsV2(
      new ListObjectsV2Command({ Bucket, StartAfter: "\u{FFFD}" }),
    );

    // Then only the key above it is left.
    assertArrayEquals(keysOf(output.Contents), ["\u{20000}"]);
  });

  it("walks every key once a page at a time", async () => {
    // Given a Bucket whose keys sort differently as UTF-16 and as UTF-8.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    await putKeys(simS3, Bucket, written);

    // When it is walked one key a page with the token each page hands back.
    const walked: (string | undefined)[] = [];
    let ContinuationToken: string | undefined;
    do {
      // eslint-disable-next-line no-await-in-loop -- each page needs the last one's token
      const page = await simS3.listObjectsV2(
        new ListObjectsV2Command({ Bucket, MaxKeys: 1, ContinuationToken }),
      );
      walked.push(...keysOf(page.Contents));
      ContinuationToken = page.NextContinuationToken;
    } while (
      ContinuationToken !== undefined &&
      walked.length <= ordered.length
    );

    // Then no key is repeated or missed.
    assertArrayEquals(walked, ordered);
  });

  it("orders and pages common prefixes the same way", async () => {
    // Given a folder on either side of the surrogate range.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    await putKeys(simS3, Bucket, ["\u{20000}/1", "\u{20000}/2", "\u{FB00}/1"]);

    // When the folders are listed one a page.
    const first = await simS3.listObjectsV2(
      new ListObjectsV2Command({ Bucket, Delimiter: "/", MaxKeys: 1 }),
    );
    const second = await simS3.listObjectsV2(
      new ListObjectsV2Command({
        Bucket,
        Delimiter: "/",
        MaxKeys: 1,
        ContinuationToken: first.NextContinuationToken,
      }),
    );

    // Then they come back in UTF-8 order, and the second page is the last.
    assertArrayEquals(prefixesOf(first.CommonPrefixes), ["\u{FB00}/"]);
    assertArrayEquals(prefixesOf(second.CommonPrefixes), ["\u{20000}/"]);
    assertFalse(second.IsTruncated);
  });

  it("lists and pages versions by the UTF-8 bytes of their keys", async () => {
    // Given a versioned Bucket holding the same keys.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    await simS3.putBucketVersioning(
      new PutBucketVersioningCommand({
        Bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    await putKeys(simS3, Bucket, written);

    // When its versions are listed whole, and from a key marker.
    const whole = await simS3.listObjectVersions(
      new ListObjectVersionsCommand({ Bucket }),
    );
    const resumed = await simS3.listObjectVersions(
      new ListObjectVersionsCommand({ Bucket, KeyMarker: "\u{FB00}" }),
    );

    // Then both follow the UTF-8 order.
    assertArrayEquals(keysOf(whole.Versions), ordered);
    assertArrayEquals(keysOf(resumed.Versions), ["\u{20000}"]);
  });

  it("lists multipart uploads by the UTF-8 bytes of their keys", async () => {
    // Given an upload in progress for each key.
    const simS3 = new SimS3();
    const Bucket = await makeBucket(simS3);
    for (const Key of written) {
      // eslint-disable-next-line no-await-in-loop -- started out of order on purpose
      await simS3.createMultipartUpload(
        new CreateMultipartUploadCommand({ Bucket, Key }),
      );
    }

    // When the uploads are listed.
    const output = await simS3.listMultipartUploads(
      new ListMultipartUploadsCommand({ Bucket }),
    );

    // Then the keys come back in UTF-8 order, upper case before lower.
    assertArrayEquals(keysOf(output.Uploads), ordered);
  });
});
