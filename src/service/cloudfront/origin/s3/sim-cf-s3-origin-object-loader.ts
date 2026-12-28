import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import type { SimS3BucketName } from "../../../s3/bucket/sim-s3-bucket.js";
import type { SimS3ReadPrecondition } from "../../../s3/command/object/sim-s3-read-precondition.js";
import type { SimS3RequestOptions } from "../../../s3/command/sim-s3-request-options.js";
import { SimS3NoSuchKey } from "../../../s3/error/sim-s3.error.js";
import { SimS3NotModified } from "../../../s3/error/sim-s3-not-modified.error.js";
import { simS3UnquotedETag } from "../../../s3/object/s3-object-etag.js";
import { SimS3Object } from "../../../s3/object/s3-object.js";
import { simS3WriteMetadata } from "../../../s3/object/s3-write-metadata.js";
import type { SimS3 } from "../../../s3/sim-s3.js";
import { simS3BodyToBuffer } from "../../../s3/storage/s3-body-buffer.js";
import { simCfHttpDateInstant } from "../../cache/sim-cf-http-date.js";
import type { SimCfS3OriginBucket } from "./sim-cf-s3-origin-bucket.js";

/**
 * Reads Objects for a CloudFront S3 Origin.
 *
 * The Bucket policy is the only thing that can make an Object readable, whether
 * the Origin reads anonymously or as the CloudFront service principal an origin
 * access control signs for. Reading through the ordinary GetObject command is
 * what applies it: a Bucket whose policy covers neither answers the
 * Distribution 403 here as it does in real S3.
 *
 * Who the read is made as comes in per Object, from `SimCfS3OriginSigner`,
 * because it depends on the Distribution the request arrived at.
 */
export class SimCfS3OriginObjectLoader {
  private readonly simS3: SimS3;
  private readonly bucketName: SimS3BucketName;

  constructor(originBucket: SimCfS3OriginBucket) {
    this.simS3 = originBucket.simS3;
    this.bucketName = originBucket.bucket.bucketName;
  }

  /**
   * Load an Object, nothing when the Bucket holds no such key, or the denial
   * when the Bucket policy does not allow the read. A read whose conditional
   * headers name the Object as it stands is answered as not modified.
   *
   * A denial is reported rather than raised because it is an Origin response
   * of its own: absence is 404 and denial is 403, and the Distribution can
   * have a different custom error response for each.
   */
  async load(
    objectKey: string,
    requestHeaders: Headers,
    requestOptions: SimS3RequestOptions,
  ): Promise<SimS3Object | SimS3NotModified | SimIamAccessDenied | undefined> {
    try {
      const output = await this.simS3.getObject(
        {
          input: {
            Bucket: this.bucketName,
            Key: objectKey,
            ...readConditions(requestHeaders),
          },
        },
        requestOptions,
      );

      // A read answers with the same metadata members a write carries, so the
      // Object the Origin serves is rebuilt from them the way one being stored
      // would be. Reading only `Metadata` would drop the content type and the
      // encoding, and the Distribution would serve bytes no client can decode.
      // The write time and the ETag are the ones the Bucket holds, which a
      // viewer's conditional headers are compared with.
      return new SimS3Object({
        key: objectKey,
        body: await simS3BodyToBuffer(output.Body as AsyncIterable<Buffer>),
        metadata: simS3WriteMetadata(output),
        ...(output.LastModified !== undefined && {
          lastModified: output.LastModified,
        }),
        ...(output.ETag !== undefined && {
          etag: simS3UnquotedETag(output.ETag),
        }),
      });
    } catch (error) {
      if (error instanceof SimS3NoSuchKey) {
        return undefined;
      }

      if (
        error instanceof SimIamAccessDenied ||
        error instanceof SimS3NotModified
      ) {
        return error;
      }

      // Anything else is the Bucket itself being unreachable, which the
      // Distribution has no response for and should not hide.
      throw error;
    }
  }
}

/**
 * The conditions a request's headers put on reading the Object.
 */
function readConditions(headers: Headers): SimS3ReadPrecondition {
  const ifNoneMatch = headers.get("if-none-match");
  const ifModifiedSince = simCfHttpDateInstant(
    headers.get("if-modified-since") ?? "",
  );

  return {
    ...(ifNoneMatch !== null && { IfNoneMatch: ifNoneMatch }),
    ...(ifModifiedSince !== undefined && {
      IfModifiedSince: new Date(ifModifiedSince),
    }),
  };
}
