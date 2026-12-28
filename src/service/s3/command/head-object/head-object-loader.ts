import { SimS3NotFound } from "../../error/sim-s3.error.js";
import { simS3QuotedETag } from "../../object/s3-object-etag.js";
import { simS3ObjectStorageReport } from "../../object/s3-object-storage-report.js";
import type { SimS3ReadObjectVersion } from "../object/sim-s3-read-object-version.js";
import { simS3RequireReadPrecondition } from "../object/sim-s3-read-precondition.js";
import type {
  SimHeadObjectCommandInput,
  SimHeadObjectCommandOutput,
} from "./head-object.command.js";

/**
 * Describes an authorized S3 Object without reading it out.
 *
 * The command handler reads the Object and authorizes the caller before calling
 * this. What comes back is what a read would have said about the Object, with
 * the length it would have sent in place of the body itself.
 */
export class HeadObjectLoader {
  /**
   * Describe what was read, or refuse a key that held nothing or an Object
   * failing a condition the request stated.
   */
  describe(
    read: SimS3ReadObjectVersion | undefined,
    request: SimHeadObjectCommandInput,
  ): SimHeadObjectCommandOutput {
    if (read === undefined) {
      throw new SimS3NotFound(`No S3 Object named ${request.Key}`);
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
