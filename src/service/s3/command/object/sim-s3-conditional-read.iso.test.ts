import { faker } from "@faker-js/faker/locale/en";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimS3Error } from "../../error/sim-s3.error.js";
import type { SimS3 } from "../../sim-s3.js";
import type { SimS3ReadPrecondition } from "./sim-s3-read-precondition.js";

describe("Conditional reads of a simulated S3 Object", () => {
  const written = new Date("2027-05-06T07:08:09.500Z");
  const earlier = new Date("2027-05-06T07:08:08.000Z");
  const sameSecond = new Date("2027-05-06T07:08:09.000Z");
  const otherETag = '"00000000000000000000000000000000"';

  interface StoredObject {
    readonly simS3: SimS3;
    readonly Bucket: string;
    readonly Key: string;
    readonly etag: string;
  }

  async function storedObject(): Promise<StoredObject> {
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simAws.clock().setTo(written);
    const simS3 = simAws.s3();
    const Bucket = `reports-${faker.string.uuid()}`;
    const Key = `${faker.string.uuid()}.csv`;

    await simS3.createBucket(new CreateBucketCommand({ Bucket }));
    const { ETag } = await simS3.putObject(
      new PutObjectCommand({ Bucket, Key, Body: "period,total" }),
    );
    assertNonNullable(ETag);

    return { simS3, Bucket, Key, etag: ETag };
  }

  /**
   * The status a GET and a HEAD both answer with under one condition.
   */
  async function statusUnder(
    stored: StoredObject,
    condition: SimS3ReadPrecondition,
  ): Promise<number> {
    const { simS3, Bucket, Key } = stored;
    const reads = [
      async (): Promise<unknown> =>
        await simS3.getObject({ input: { Bucket, Key, ...condition } }),
      async (): Promise<unknown> =>
        await simS3.headObject({ input: { Bucket, Key, ...condition } }),
    ];
    const [get, head] = await Promise.all(
      reads.map(async (read) => {
        try {
          await read();
          return 200;
        } catch (error) {
          assertInstanceOf(error, SimS3Error);
          return error.$metadata.httpStatusCode;
        }
      }),
    );
    assertNonNullable(get);
    assertIdentical(head, get);

    return get;
  }

  it.each([
    { name: "a matching If-Match", match: "own", status: 200 },
    { name: "a different If-Match", match: "other", status: 412 },
    { name: "a matching If-None-Match", noneMatch: "own", status: 304 },
    { name: "a different If-None-Match", noneMatch: "other", status: 200 },
    { name: "an If-Match list naming it", match: "listed", status: 200 },
    { name: "an If-Match list of others", match: "others", status: 412 },
    {
      name: "an If-None-Match list naming it",
      noneMatch: "listed",
      status: 304,
    },
    {
      name: "an If-None-Match list of others",
      noneMatch: "others",
      status: 200,
    },
    {
      name: "a tag quoting its ETag after a comma",
      match: "comma",
      status: 412,
    },
    { name: "a change since the date", modifiedSince: earlier, status: 200 },
    {
      name: "no change since the second it was written",
      modifiedSince: sameSecond,
      status: 304,
    },
    { name: "a change it forbids", unmodifiedSince: earlier, status: 412 },
    {
      name: "a write within the second it allows",
      unmodifiedSince: sameSecond,
      status: 200,
    },
    {
      name: "a matching If-Match over an older If-Unmodified-Since",
      match: "own",
      unmodifiedSince: earlier,
      status: 200,
    },
    {
      name: "a matching If-None-Match over an older If-Modified-Since",
      noneMatch: "own",
      modifiedSince: earlier,
      status: 304,
    },
  ])("answers $status to $name", async (condition) => {
    // Given an Object written at a known time.
    const stored = await storedObject();
    const etags: Record<string, string> = {
      own: stored.etag,
      other: otherETag,
      listed: `${otherETag}, ${stored.etag}`,
      others: `${otherETag}, "ffffffffffffffffffffffffffffffff"`,
      comma: `"stale,${stored.etag.replaceAll('"', "")}"`,
    };

    // When it is read under the condition.
    const status = await statusUnder(stored, {
      IfMatch: etags[condition.match ?? ""],
      IfNoneMatch: etags[condition.noneMatch ?? ""],
      IfModifiedSince: condition.modifiedSince,
      IfUnmodifiedSince: condition.unmodifiedSince,
    });

    // Then the condition decides what comes back.
    assertIdentical(status, condition.status);
  });

  it("names a failed condition as real S3 does", async () => {
    // Given an Object the caller believes has another ETag.
    const { simS3, Bucket, Key } = await storedObject();

    // When it is read on that belief.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simS3.getObject(
          new GetObjectCommand({ Bucket, Key, IfMatch: otherETag }),
        ),
    );

    // Then the read is refused by name.
    assertIdentical(error.name, "PreconditionFailed");
  });

  it("reports a missing key ahead of any condition on it", async () => {
    // Given a Bucket holding a different key.
    const { simS3, Bucket } = await storedObject();

    // When a key it never held is asked about conditionally.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simS3.headObject(
          new HeadObjectCommand({
            Bucket,
            Key: faker.string.uuid(),
            IfMatch: "*",
          }),
        ),
    );

    // Then the key is what is missing.
    assertIdentical(error.name, "NotFound");
  });
});
