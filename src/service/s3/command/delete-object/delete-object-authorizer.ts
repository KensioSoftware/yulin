import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import { simS3AuthorizeAction } from "../authorize/sim-s3-authorize-action.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

interface DeleteObjectAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

interface SimS3DeleteAuthorization {
  readonly bucket: SimS3Bucket;
  readonly key: string;
  readonly versionId: string | undefined;
  readonly ifMatch: string | undefined;
  readonly options: SimS3RequestOptions | undefined;
}

/**
 * Applies IAM authorization to one key of a DeleteObject or DeleteObjects
 * request.
 *
 * Every decision is made against the Object ARN. Removing a named version is
 * granted by `s3:DeleteObjectVersion`, and `s3:DeleteObject` has no say in it.
 * A delete conditional on an ETag also needs `s3:GetObject`, because whether it
 * succeeds says something about what the Object holds.
 */
export class DeleteObjectAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;

  constructor(properties: DeleteObjectAuthorizerProperties) {
    this.iam = properties.iam;
  }

  /**
   * Ensure the caller may remove the requested S3 Object, answering the
   * principal the event notification has to name.
   */
  authorize(request: SimS3DeleteAuthorization): SimAwsResolvedCaller {
    const { bucket, key, versionId, ifMatch, options } = request;
    const target = {
      iam: this.iam,
      resource: `${simS3BucketArn(bucket.bucketName)}/${key}`,
      bucket,
      options,
    };

    if (ifMatch !== undefined && ifMatch !== "*") {
      simS3AuthorizeAction({ ...target, action: "s3:GetObject" });
    }

    return simS3AuthorizeAction({
      ...target,
      action:
        versionId === undefined ? "s3:DeleteObject" : "s3:DeleteObjectVersion",
    });
  }
}
