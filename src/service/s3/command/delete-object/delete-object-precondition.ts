import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import {
  SimS3NoSuchKey,
  SimS3PreconditionFailed,
} from "../../error/sim-s3.error.js";
import {
  simS3ETagMatches,
  simS3PreconditionMessage,
} from "../object/sim-s3-write-precondition.js";

/**
 * Refuse a delete whose `If-Match` does not hold against the key's current
 * version.
 *
 * A key behind a delete marker fails the condition. A key that never held
 * anything answers `NoSuchKey`. The current version is what counts even where
 * the request names another one to remove.
 *
 * https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-deletes.html
 */
export async function simS3RequireDeletePrecondition(
  bucket: SimS3Bucket,
  key: string,
  ifMatch: string | undefined,
): Promise<void> {
  if (ifMatch === undefined) {
    return;
  }

  const current = await bucket.getObject(key);

  if (current !== undefined && simS3ETagMatches(ifMatch, current.etag)) {
    return;
  }

  if (
    current === undefined &&
    bucket.getVersions().current(key) === undefined
  ) {
    throw new SimS3NoSuchKey(`No S3 Object named ${key}`);
  }

  throw new SimS3PreconditionFailed(simS3PreconditionMessage);
}
