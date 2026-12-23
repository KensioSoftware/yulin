import { Readable } from "node:stream";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import { simS3QuotedETag } from "../../object/s3-object-etag.js";
import { simS3ObjectStorageReport } from "../../object/s3-object-storage-report.js";
import {
  simS3ContentRange,
  simS3ReadObjectRange,
} from "../../object/s3-object-range.js";
import { simS3ReadObjectVersion } from "../object/sim-s3-read-object-version.js";
import { simS3RequireReadPrecondition } from "../object/sim-s3-read-precondition.js";
import type {
  SimGetObjectCommandInput,
  SimGetObjectCommandOutput,
} from "./get-object.command.js";

/**
 * Loads an authorized S3 Object and converts it to a GetObject response.
 *
 * The command handler performs IAM authorization before calling this class.
 * Keeping Object lookup behind that authorization boundary prevents denied
 * callers from learning whether a key exists.
 *
 * This class owns both storage lookup and response conversion because the SDK
 * response is a representation of the stored Object:
 *
 * - a `VersionId` naming a version the Bucket never issued becomes
 *   NoSuchVersion;
 * - a condition the Object fails ends the read before any bytes are sent;
 * - the stored Buffer, or the part of it the read asked for, becomes the
 *   readable response body;
 * - what S3 was told about the Object becomes the response's own fields, and
 *   what the caller attached to it becomes the response metadata;
 * - the Object's content hash and write time become its ETag and LastModified.
 *
 * Bucket resolution remains in the command handler because AWS request ordering
 * requires a missing Bucket to be reported before Object authorization.
 */
export class GetObjectLoader {
  /**
   * Read an Object, or the range of it that was asked for, from the resolved
   * Bucket, and build its SDK command output.
   *
   * Answering `undefined` means the key holds nothing. The command handler
   * turns that into the error the caller's permissions allow, which for a
   * missing key is a decision of its own.
   */
  async load(
    bucket: SimS3Bucket,
    key: string,
    request: SimGetObjectCommandInput = {},
  ): Promise<SimGetObjectCommandOutput | undefined> {
    const read = await simS3ReadObjectVersion(bucket, key, request.VersionId);
    if (read === undefined) {
      return undefined;
    }

    const object = read.object;
    simS3RequireReadPrecondition(object, request);

    const size = object.body.length;
    const range = simS3ReadObjectRange(request.Range, size);
    const body =
      range === undefined
        ? object.body
        : object.body.subarray(range.start, range.end + 1);

    return {
      ...object.metadata.system,
      Body: Readable.from([body]),
      Metadata: object.metadata.userDefined,
      // The ETag identifies the Object rather than the bytes being sent. A
      // client reading it in pieces compares the value across them to see
      // whether the Object changed underneath it.
      ETag: simS3QuotedETag(object.etag),
      LastModified: object.lastModified,
      ContentLength: body.length,
      ...(read.versionId !== undefined && { VersionId: read.versionId }),
      ...simS3ObjectStorageReport(object),
      ...read.lock?.reported,
      ...(range !== undefined && {
        ContentRange: simS3ContentRange(range, size),
      }),
      $metadata: {},
    };
  }
}
