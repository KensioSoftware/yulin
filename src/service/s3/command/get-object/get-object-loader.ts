import { Readable } from "node:stream";
import { simS3QuotedETag } from "../../object/s3-object-etag.js";
import { simS3ObjectStorageReport } from "../../object/s3-object-storage-report.js";
import {
  simS3ContentRange,
  simS3ReadObjectRange,
} from "../../object/s3-object-range.js";
import type { SimS3ReadObjectVersion } from "../object/sim-s3-read-object-version.js";
import type { SimGetObjectCommandOutput } from "./get-object.command.js";

/**
 * Converts an authorized S3 Object to a GetObject response.
 *
 * The command handler reads the Object and performs IAM authorization before
 * calling this class. The response is built from the Object the decision was
 * made on:
 *
 * - the stored Buffer, or the part of it the read asked for, becomes the
 *   readable response body;
 * - what S3 was told about the Object becomes the response's own fields, and
 *   what the caller attached to it becomes the response metadata;
 * - the Object's content hash and write time become its ETag and LastModified.
 */
export class GetObjectLoader {
  /**
   * Build the SDK command output for an Object, or for the range of it that
   * was asked for.
   */
  load(
    read: SimS3ReadObjectVersion,
    rangeHeader?: string,
  ): SimGetObjectCommandOutput {
    const object = read.object;

    const size = object.body.length;
    const range = simS3ReadObjectRange(rangeHeader, size);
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
