import type { SimIamConditionValue } from "../../../iam/policy/sim-iam-policy.js";
import type { SimS3ObjectTagSet } from "../../object/s3-object-tags.js";

/** Condition keys a request adds to the ones every S3 request carries. */
export type SimS3Conditions = Readonly<Record<string, SimIamConditionValue>>;

/**
 * The tags already on the Object a request names, as `s3:ExistingObjectTag`.
 *
 * An Object that was not found has no tags, and the request is authorized
 * without them.
 */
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
