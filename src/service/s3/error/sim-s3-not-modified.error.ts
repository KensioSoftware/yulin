import { SimS3Error } from "./sim-s3.error.js";

/**
 * Simulated S3 answer to a conditional read of an Object the caller already
 * holds.
 *
 * A 304 has no body to carry an error code, and the SDK names an error without
 * one `Unknown`. The status in `$metadata` is what a caller tells it by. The
 * response still carries the Object's ETag and last-modified time.
 */
export class SimS3NotModified extends SimS3Error {
  public override readonly name = "Unknown";

  constructor(
    public readonly etag: string,
    public readonly lastModified: Date,
  ) {
    super("Not Modified", { httpStatusCode: 304 });
  }
}
