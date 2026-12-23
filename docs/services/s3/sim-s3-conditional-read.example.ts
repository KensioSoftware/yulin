/**
 * Reading a simulated S3 Object only where it has changed.
 */

import {
  CreateBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const simS3 = simAws.s3();

await simS3.createBucket(new CreateBucketCommand({ Bucket: "price-lists" }));
const written = await simS3.putObject(
  new PutObjectCommand({
    Bucket: "price-lists",
    Key: "spring.json",
    Body: JSON.stringify({ tulip: 3 }),
  }),
);

try {
  await simS3.getObject(
    new GetObjectCommand({
      Bucket: "price-lists",
      Key: "spring.json",
      IfNoneMatch: written.ETag,
    }),
  );
} catch (error) {
  // The SDK raises a 304 as an error, and has no code to name it by.
  const { $metadata } = error as { $metadata?: { httpStatusCode?: number } };
  console.log($metadata?.httpStatusCode); // 304
}
