import type { SimS3Object } from "../../object/s3-object.js";
import { simS3ETagMatches } from "./sim-s3-write-precondition.js";

/**
 * Whether an Object is the one a request expects to find.
 *
 * Real S3 follows RFC 7232. The ETag condition decides on its own where both
 * are stated, and an Object matching it passes however recently it changed.
 */
export function simS3IsExpectedObject(
  object: SimS3Object,
  ifMatch: string | undefined,
  ifUnmodifiedSince: Date | undefined,
): boolean {
  if (ifMatch !== undefined) {
    return simS3ETagMatches(ifMatch, object.etag);
  }

  return (
    ifUnmodifiedSince === undefined ||
    wholeSeconds(object.lastModified) <= wholeSeconds(ifUnmodifiedSince)
  );
}

/**
 * Whether an Object differs from the one a request already holds.
 *
 * The ETag condition decides on its own here too. HTTP dates carry whole
 * seconds, and the Object's last-modified time is compared at that precision.
 */
export function simS3IsChangedObject(
  object: SimS3Object,
  ifNoneMatch: string | undefined,
  ifModifiedSince: Date | undefined,
): boolean {
  if (ifNoneMatch !== undefined) {
    return !simS3ETagMatches(ifNoneMatch, object.etag);
  }

  return (
    ifModifiedSince === undefined ||
    wholeSeconds(object.lastModified) > wholeSeconds(ifModifiedSince)
  );
}

function wholeSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}
