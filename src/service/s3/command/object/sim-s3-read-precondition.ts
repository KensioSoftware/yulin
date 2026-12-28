import type { SimS3Object } from "../../object/s3-object.js";
import { simS3QuotedETag } from "../../object/s3-object-etag.js";
import { simS3CacheHeaders } from "../../object/s3-system-metadata-read.js";
import { SimS3NotModified } from "../../error/sim-s3-not-modified.error.js";
import { SimS3PreconditionFailed } from "../../error/sim-s3.error.js";
import {
  simS3IsChangedObject,
  simS3IsExpectedObject,
} from "./sim-s3-object-condition.js";
import { simS3PreconditionMessage } from "./sim-s3-write-precondition.js";

/**
 * The conditions a read can place on the Object it finds.
 *
 * GetObject and HeadObject both take these, as the four HTTP conditional
 * request headers.
 */
export interface SimS3ReadPrecondition {
  readonly IfMatch?: string | undefined;
  readonly IfNoneMatch?: string | undefined;
  readonly IfModifiedSince?: Date | undefined;
  readonly IfUnmodifiedSince?: Date | undefined;
}

/**
 * Stop a read whose conditions do not hold against the Object it found.
 *
 * An Object other than the expected one is `PreconditionFailed`. An Object the
 * caller already holds is `304 Not Modified`, which the SDK raises as an error.
 *
 * https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-reads.html
 */
export function simS3RequireReadPrecondition(
  object: SimS3Object,
  condition: SimS3ReadPrecondition,
): void {
  const { IfMatch, IfNoneMatch, IfModifiedSince, IfUnmodifiedSince } =
    condition;

  if (!simS3IsExpectedObject(object, IfMatch, IfUnmodifiedSince)) {
    throw new SimS3PreconditionFailed(simS3PreconditionMessage);
  }

  if (!simS3IsChangedObject(object, IfNoneMatch, IfModifiedSince)) {
    throw new SimS3NotModified(
      simS3QuotedETag(object.etag),
      object.lastModified,
      simS3CacheHeaders(object.metadata.values),
    );
  }
}
