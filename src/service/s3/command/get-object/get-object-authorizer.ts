import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import { simS3AuthorizeAction } from "../authorize/sim-s3-authorize-action.js";
import { simS3StoredTagConditions } from "../authorize/sim-s3-tag-conditions.js";
import { simS3HoldLookup } from "../object/sim-s3-held-lookup.js";
import {
  type SimS3ReadObjectVersion,
  simS3ReadObjectVersion,
} from "../object/sim-s3-read-object-version.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";

interface GetObjectAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

/**
 * Applies IAM authorization to an S3 GetObject request.
 *
 * A read is authorized against the target Object ARN. One naming a version is
 * granted by `s3:GetObjectVersion`, and `s3:GetObject` has no say in it. A read
 * that finds nothing is authorized a second time, against the Bucket ARN,
 * because real S3 decides between AccessDenied and NoSuchKey on
 * `s3:ListBucket`.
 */
export class GetObjectAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;

  constructor(properties: GetObjectAuthorizerProperties) {
    this.iam = properties.iam;
  }

  /**
   * Read an Object, or the version of it the request named, for a caller
   * allowed to read it.
   *
   * The decision can depend on the Object's tags, and the lookup comes first.
   * How it went is held until the caller is authorized. A denied caller cannot
   * learn whether the Object exists, and an allowed one is answered with the
   * Object the decision was made on.
   *
   * Answering `undefined` means the key holds nothing, and that the caller may
   * be told so.
   */
  async read(
    bucket: SimS3Bucket,
    key: string,
    versionId: string | undefined,
    options?: SimS3RequestOptions,
  ): Promise<SimS3ReadObjectVersion | undefined> {
    const lookup = await simS3HoldLookup(
      async () => await simS3ReadObjectVersion(bucket, key, versionId),
    );

    simS3AuthorizeAction({
      iam: this.iam,
      action: versionId === undefined ? "s3:GetObject" : "s3:GetObjectVersion",
      resource: `arn:aws:s3:::${bucket.bucketName}/${key}`,
      bucket,
      options,
      conditions: simS3StoredTagConditions(lookup.found?.object.tags),
    });

    const read = lookup.reveal();

    if (read === undefined) {
      this.authorizeMissingKey(bucket, options);
    }

    return read;
  }

  /**
   * Ensure the caller may be told that the Bucket holds no such key.
   *
   * Which keys a Bucket holds is what a listing tells you. Real S3 admits the
   * absence only to a caller holding `s3:ListBucket` on the Bucket. Everyone
   * else gets the same AccessDenied whether the key is there or not.
   */
  private authorizeMissingKey(
    bucket: SimS3Bucket,
    options?: SimS3RequestOptions,
  ): void {
    simS3AuthorizeAction({
      iam: this.iam,
      action: "s3:ListBucket",
      resource: `arn:aws:s3:::${bucket.bucketName}`,
      bucket,
      options,
    });
  }
}
