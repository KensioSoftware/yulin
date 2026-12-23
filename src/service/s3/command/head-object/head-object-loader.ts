import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import { simS3QuotedETag } from "../../object/s3-object-etag.js";
import { simS3ObjectStorageReport } from "../../object/s3-object-storage-report.js";
import { simS3ReadObjectVersion } from "../object/sim-s3-read-object-version.js";
import { simS3RequireReadPrecondition } from "../object/sim-s3-read-precondition.js";
import type {
  SimHeadObjectCommandInput,
  SimHeadObjectCommandOutput,
} from "./head-object.command.js";

/**
 * Describes an authorized S3 Object without reading it out.
 *
 * The command handler authorizes before calling this, which is what keeps a
 * denied caller from learning whether a key exists. What comes back is what a
 * read would have said about the Object, with the length it would have sent in
 * place of the body itself.
 */
export class HeadObjectLoader {
  /**
   * Describe an Object in the resolved Bucket, or answer `undefined` where the
   * key holds nothing.
   */
  async describe(
    bucket: SimS3Bucket,
    key: string,
    request: SimHeadObjectCommandInput,
  ): Promise<SimHeadObjectCommandOutput | undefined> {
    const read = await simS3ReadObjectVersion(bucket, key, request.VersionId);
    if (read === undefined) {
      return undefined;
    }

    const object = read.object;
    simS3RequireReadPrecondition(object, request);

    return {
      ...object.metadata.system,
      ContentLength: object.body.length,
      Metadata: object.metadata.userDefined,
      ETag: simS3QuotedETag(object.etag),
      LastModified: object.lastModified,
      ...(read.versionId !== undefined && { VersionId: read.versionId }),
      ...simS3ObjectStorageReport(object),
      ...read.lock?.reported,
      $metadata: {},
    };
  }
}
