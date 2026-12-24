import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import type { SimS3ObjectTagSet } from "../../object/s3-object-tags.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";
import { simS3AuthorizeAction } from "./sim-s3-authorize-action.js";
import { simS3RequestTagConditions } from "./sim-s3-tag-conditions.js";
import {
  simS3WriteConditions,
  type SimS3ConditionedWrite,
} from "./sim-s3-write-conditions.js";

/** One write into a Bucket, as the decisions to allow it are asked for. */
export interface SimS3AuthorizedWrite {
  readonly bucket: SimS3Bucket;
  readonly key: string;
  /** What the request states about the Object it is writing. */
  readonly input: SimS3ConditionedWrite;
  /** The tags the request puts on the Object, where it states any. */
  readonly tags?: SimS3ObjectTagSet | undefined;
  /** Whether an Object appears under the key once the request succeeds. */
  readonly createsObject: boolean;
  readonly options: SimS3RequestOptions | undefined;
}

/**
 * Ensure the caller may make a write, and may tag what it writes.
 *
 * Every write is granted by `s3:PutObject` on the Object ARN. A write carrying
 * tags is a second decision, on `s3:PutObjectTagging`. Both see the tags and
 * the headers the request stated.
 */
export function simS3AuthorizeWrite(
  iam: SimIamInterServiceAuthZ,
  write: SimS3AuthorizedWrite,
): SimAwsResolvedCaller {
  const { bucket, key, input, tags, createsObject, options } = write;
  const request = {
    iam,
    resource: `${simS3BucketArn(bucket.bucketName)}/${key}`,
    bucket,
    options,
    conditions: {
      ...simS3WriteConditions(input, createsObject),
      ...simS3RequestTagConditions(tags),
    },
  };
  const caller = simS3AuthorizeAction({ ...request, action: "s3:PutObject" });

  if (tags !== undefined && !tags.isEmpty) {
    simS3AuthorizeAction({ ...request, action: "s3:PutObjectTagging" });
  }

  return caller;
}
