import type { SimS3ObjectWriteStorage } from "../../object/s3-write-storage.js";
import type { SimS3WritePrecondition } from "../object/sim-s3-write-precondition.js";
import type { SimS3Conditions } from "./sim-s3-tag-conditions.js";

/**
 * The members of a write that a policy can be conditioned on.
 */
export interface SimS3ConditionedWrite
  extends SimS3ObjectWriteStorage, SimS3WritePrecondition {
  readonly CopySource?: string | undefined;
  readonly MetadataDirective?: string | undefined;
}

/**
 * The condition keys a write supplies from its own headers.
 *
 * Each key carries what the request stated. A Bucket's default encryption
 * supplies no `s3:x-amz-server-side-encryption`, and a policy requiring the
 * header refuses a write that relied on the default, as real S3 does.
 *
 * `s3:ObjectCreationOperation` tells a request that puts an Object under a key
 * from one that starts an upload or sends a part. Both are granted by
 * `s3:PutObject`, and only the first can carry `If-None-Match`.
 */
export function simS3WriteConditions(
  write: SimS3ConditionedWrite,
  createsObject: boolean,
): SimS3Conditions {
  const stated: Readonly<Record<string, string | undefined>> = {
    "s3:x-amz-server-side-encryption": write.ServerSideEncryption,
    "s3:x-amz-storage-class": write.StorageClass,
    "s3:x-amz-copy-source": write.CopySource,
    "s3:x-amz-metadata-directive": write.MetadataDirective,
    "s3:if-match": write.IfMatch,
    "s3:if-none-match": write.IfNoneMatch,
  };

  return {
    ...Object.fromEntries(
      Object.entries(stated).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    "s3:ObjectCreationOperation": createsObject,
  };
}
