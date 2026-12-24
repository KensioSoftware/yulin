import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import type { SimS3Object } from "../../object/s3-object.js";
import { simS3WriteTags } from "../../object/s3-write-tagging.js";
import { simS3AuthorizeAction } from "../authorize/sim-s3-authorize-action.js";
import { simS3StoredTagConditions } from "../authorize/sim-s3-tag-conditions.js";
import { simS3AuthorizeWrite } from "../authorize/sim-s3-write-authorizer.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";
import type { SimCopyObjectCommandInput } from "./copy-object.command.js";
import { simS3CopyReplacesTags } from "./copy-object-tag-authorization.js";

interface CopyObjectAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

/** One copy, as the decisions to allow it are asked for. */
export interface SimS3AuthorizedCopy {
  readonly source: SimS3Bucket;
  readonly sourceKey: string;
  readonly destination: SimS3Bucket;
  readonly key: string;
  readonly input: SimCopyObjectCommandInput;
  readonly options: SimS3RequestOptions | undefined;
}

/**
 * Applies IAM authorization to an S3 CopyObject request.
 *
 * A copy is a read of the source and a write of the destination. Tags are
 * granted apart from both, whether the copy carries the source's or states its
 * own.
 */
export class CopyObjectAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;

  constructor(properties: CopyObjectAuthorizerProperties) {
    this.iam = properties.iam;
  }

  /**
   * Ensure the caller may read the source and write the destination, answering
   * the caller of the write.
   *
   * `stored` is the source Object, or nothing where the lookup found none.
   */
  authorize(
    copy: SimS3AuthorizedCopy,
    stored: SimS3Object | undefined,
  ): SimAwsResolvedCaller {
    const { source, sourceKey, destination, key, input, options } = copy;

    simS3AuthorizeAction({
      iam: this.iam,
      action: "s3:GetObject",
      resource: `${simS3BucketArn(source.bucketName)}/${sourceKey}`,
      bucket: source,
      options,
      conditions: simS3StoredTagConditions(stored?.tags),
    });

    return simS3AuthorizeWrite(this.iam, {
      bucket: destination,
      key,
      input,
      tags: simS3CopyReplacesTags(input)
        ? simS3WriteTags(input, "CopyObjectCommand")
        : undefined,
      createsObject: true,
      options,
    });
  }
}
