import { GetObjectCommand } from "@aws-sdk/client-s3";
import {
  assertArrayEmpty,
  assertIdentical,
  assertNonNullable,
  assertStringEndsWith,
  assertStringStartsWith,
} from "@kensio/smartass";
import { gunzipSync } from "node:zlib";
import { describe, it } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
  makeFirehoseDelivery,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simS3BodyToBuffer } from "../../s3/storage/s3-body-buffer.js";

describe("What a Firehose S3 destination writes", () => {
  it("compresses an Object with GZIP and says so in its key", async () => {
    // Given a destination compressing with GZIP
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseDelivery(simAws, {
      destination: { CompressionFormat: "GZIP" },
    });

    // When records are delivered
    await putLines(simAws, "one\n", "two\n");
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the Object is a gzip file of them
    const [key = ""] = await deliveredObjectKeys(simAws, bucketName);
    const { Body } = await simAws
      .s3()
      .getObject(new GetObjectCommand({ Bucket: bucketName, Key: key }));
    assertNonNullable(Body);
    assertStringEndsWith(key, ".gz");
    assertIdentical(
      gunzipSync(await simS3BodyToBuffer(Body)).toString("utf8"),
      "one\ntwo\n",
    );
  });

  it("puts a declared FileExtension on the key instead", async () => {
    // Given a compressing destination with an extension of its own
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseDelivery(simAws, {
      destination: { CompressionFormat: "GZIP", FileExtension: ".json.gz" },
    });

    // When a record is delivered
    await putLines(simAws, "{}\n");
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the key ends with it
    const [key = ""] = await deliveredObjectKeys(simAws, bucketName);
    assertStringEndsWith(key, ".json.gz");
  });

  it("dates the name of an Object in the destination's time zone", async () => {
    // Given a destination in Tokyo, an hour before midnight UTC
    const simAws = new SimAws();
    await simAws.clock().setTo(new Date("2026-03-09T23:00:00Z"));
    const { bucketName } = await makeFirehoseDelivery(simAws, {
      destination: { CustomTimeZone: "Asia/Tokyo" },
    });

    // When a record is delivered a minute after it is put
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the prefix and the name both read as the clock in Tokyo did
    const [key = ""] = await deliveredObjectKeys(simAws, bucketName);
    assertStringStartsWith(
      key,
      "2026/03/10/08/order-events-1-2026-03-10-08-01-",
    );
  });

  it("backs up source records as they arrived", async () => {
    // Given a transformation that drops every record, and a source backup
    const simAws = new SimAws();
    const account = `arn:aws:iam::${simAws.defaultAccountId}:root`;
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => ({
        records: records.map(({ recordId }) => ({
          recordId,
          result: "Dropped",
        })),
      }),
      destination: {
        S3BackupMode: "Enabled",
        S3BackupConfiguration: {
          BucketARN: "arn:aws:s3:::order-archive",
          RoleARN: account,
          Prefix: "source/",
          BufferingHints: { IntervalInSeconds: 60, SizeInMBs: 1 },
        },
      },
    });

    // When a record is put
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the only Object is the backup
    const [key = "", ...others] = await deliveredObjectKeys(simAws, bucketName);
    assertArrayEmpty(others);
    assertStringStartsWith(key, "source/");
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, key),
      "one\n",
    );
  });
});
