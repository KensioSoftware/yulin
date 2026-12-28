/**
 * The parts of a write or a delete that its response reports in headers.
 */
interface SimS3WriteReport {
  readonly ETag?: unknown;
  readonly VersionId?: unknown;
  readonly DeleteMarker?: unknown;
  readonly ServerSideEncryption?: unknown;
}

/**
 * The headers a write or a delete answers with.
 *
 * Each is left out where the operation reported nothing for it. A Bucket
 * keeping no versions has no version id, and a copy reports its ETag in the
 * body.
 */
export function simS3WriteResponseHeaders(
  output: SimS3WriteReport,
): Record<string, string> {
  return {
    ...header("etag", output.ETag),
    ...header("x-amz-version-id", output.VersionId),
    ...header("x-amz-server-side-encryption", output.ServerSideEncryption),
    ...(output.DeleteMarker === true && { "x-amz-delete-marker": "true" }),
  };
}

/**
 * A response carrying those headers and no body.
 */
export function simS3WriteResponse(
  status: number,
  output: SimS3WriteReport,
): Response {
  return new Response(undefined, {
    status,
    headers: simS3WriteResponseHeaders(output),
  });
}

function header(name: string, value: unknown): Record<string, string> {
  return typeof value === "string" ? { [name]: value } : {};
}
