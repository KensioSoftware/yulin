import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";

const bucketArnPrefix = "arn:aws:s3:::";

/**
 * The Bucket an ARN names.
 */
export function simFirehoseBucketName(bucketArn: string): string {
  return bucketArn.slice(bucketArnPrefix.length);
}

/**
 * Read the Bucket ARN a destination names, or refuse it.
 *
 * A Bucket ARN with a key after the Bucket name is an Object ARN, and a
 * destination naming one has named something Firehose cannot write a buffer to.
 */
export function requireSimFirehoseBucketArn(value: string | undefined): string {
  if (value === undefined || value === "") {
    throw new SimFirehoseInvalidArgumentException(
      "The S3 destination configuration is missing BucketARN",
    );
  }

  const name = value.startsWith(bucketArnPrefix)
    ? simFirehoseBucketName(value)
    : "";

  if (name === "" || name.includes("/")) {
    throw new SimFirehoseInvalidArgumentException(
      `The S3 destination BucketARN ${value} does not name a Bucket`,
    );
  }

  return value;
}

/**
 * Read the Role a destination delivers as, or refuse a destination with none.
 */
export function requireSimFirehoseRoleArn(value: string | undefined): string {
  if (value === undefined || value === "") {
    throw new SimFirehoseInvalidArgumentException(
      "The S3 destination configuration is missing RoleARN",
    );
  }

  return value;
}
