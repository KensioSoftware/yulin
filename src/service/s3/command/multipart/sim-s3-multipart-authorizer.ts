import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import type { SimS3ObjectTagSet } from "../../object/s3-object-tags.js";
import { simS3AuthorizeAction } from "../authorize/sim-s3-authorize-action.js";
import { simS3AuthorizeWrite } from "../authorize/sim-s3-write-authorizer.js";
import type { SimS3ConditionedWrite } from "../authorize/sim-s3-write-conditions.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

interface SimS3MultipartAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

/**
 * What a request of an upload states that a policy can be conditioned on.
 *
 * Starting an upload states the tags and the storage of the Object to come,
 * and completing one states the write's own conditions. The other operations
 * state nothing.
 */
export interface SimS3MultipartWrite {
  readonly input?: SimS3ConditionedWrite;
  readonly tags?: SimS3ObjectTagSet;
  /** Whether this is the completion, which puts the Object under its key. */
  readonly createsObject?: boolean;
}

/**
 * Applies IAM authorization to the operations of a multipart upload.
 *
 * The five naming an Object authorize the way PutObject does, against the ARN
 * of the Object being uploaded, because that is the write they add up to. A
 * role written to allow a caller to put an Object lets it put a large one.
 *
 * ListMultipartUploads names no Object. Asking what a Bucket has in flight is
 * granted by `s3:ListBucketMultipartUploads` on the Bucket.
 */
export class SimS3MultipartAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;

  constructor(properties: SimS3MultipartAuthorizerProperties) {
    this.iam = properties.iam;
  }

  /**
   * Ensure the caller may carry out this part of an upload.
   *
   * The resolved caller is returned rather than discarded, because it is the
   * only place in the request where the principal has been worked out, and the
   * Object event notification a completed upload raises has to say who caused
   * it.
   */
  authorize(
    bucket: SimS3Bucket,
    key: string | undefined,
    options: SimS3RequestOptions | undefined,
    write: SimS3MultipartWrite = {},
  ): SimAwsResolvedCaller {
    if (key === undefined) {
      return simS3AuthorizeAction({
        iam: this.iam,
        action: "s3:ListBucketMultipartUploads",
        resource: simS3BucketArn(bucket.bucketName),
        bucket,
        options,
      });
    }

    return simS3AuthorizeWrite(this.iam, {
      bucket,
      key,
      options,
      input: write.input ?? {},
      tags: write.tags,
      createsObject: write.createsObject ?? false,
    });
  }
}
