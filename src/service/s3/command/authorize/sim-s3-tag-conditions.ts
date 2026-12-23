import type { SimIamConditionValue } from "../../../iam/policy/sim-iam-policy.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import { SimS3Error } from "../../error/sim-s3.error.js";
import type { SimS3ObjectTagSet } from "../../object/s3-object-tags.js";
import { simS3ReadObjectVersion } from "../object/sim-s3-read-object-version.js";

/** Condition keys a request adds to the ones every S3 request carries. */
export type SimS3Conditions = Readonly<Record<string, SimIamConditionValue>>;

/**
 * The tags already on the Object a request names, as `s3:ExistingObjectTag`.
 *
 * A key holding nothing, or a version that was never issued, has no tags. The
 * request goes on to be authorized without them, and the operation reports
 * what is missing once the caller is known to be allowed to ask.
 */
export async function simS3ExistingTagConditions(
  bucket: SimS3Bucket,
  key: string,
  versionId?: string,
): Promise<SimS3Conditions> {
  try {
    const read = await simS3ReadObjectVersion(bucket, key, versionId);

    return simS3StoredTagConditions(read?.object.tags);
  } catch (error) {
    if (error instanceof SimS3Error) {
      return {};
    }

    throw error;
  }
}

/** The same keys, for an Object that has already been read. */
export function simS3StoredTagConditions(
  tags: SimS3ObjectTagSet | undefined,
): SimS3Conditions {
  return tagConditions("s3:ExistingObjectTag", tags);
}

/**
 * The tags a request asks S3 to store, as `s3:RequestObjectTag` and
 * `s3:RequestObjectTagKeys`.
 *
 * A request carrying no tags leaves both out.
 */
export function simS3RequestTagConditions(
  tags: SimS3ObjectTagSet | undefined,
): SimS3Conditions {
  if (tags === undefined || tags.isEmpty) {
    return {};
  }

  return {
    ...tagConditions("s3:RequestObjectTag", tags),
    "s3:RequestObjectTagKeys": tags.tags.map((tag) => tag.Key),
  };
}

function tagConditions(
  conditionKey: string,
  tags: SimS3ObjectTagSet | undefined,
): SimS3Conditions {
  return Object.fromEntries(
    (tags?.tags ?? []).map((tag) => [`${conditionKey}/${tag.Key}`, tag.Value]),
  );
}
