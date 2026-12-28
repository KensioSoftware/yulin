import type { SimDeleteObjectCommandInput } from "../command/delete-object/delete-object.command.js";
import type { SimHeadObjectCommandInput } from "../command/head-object/head-object.command.js";
import { optional, optionalDate } from "./api/sim-s3-api-input.js";

/**
 * What a read states about the Object beside its key.
 *
 * Both of the endpoints serving Objects read a version from the `versionId`
 * query parameter and conditions from the four HTTP conditional headers.
 */
export function simS3ServedReadInput(
  query: URLSearchParams,
  headers: Headers,
): SimHeadObjectCommandInput {
  return {
    ...optional("VersionId", query.get("versionId")),
    ...optional("IfMatch", headers.get("if-match")),
    ...optional("IfNoneMatch", headers.get("if-none-match")),
    ...optionalDate("IfModifiedSince", headers.get("if-modified-since")),
    ...optionalDate("IfUnmodifiedSince", headers.get("if-unmodified-since")),
  };
}

/**
 * What a delete states about the Object beside its key.
 */
export function simS3ServedDeleteInput(
  query: URLSearchParams,
  headers: Headers,
): SimDeleteObjectCommandInput {
  return {
    ...optional("VersionId", query.get("versionId")),
    ...optional("IfMatch", headers.get("if-match")),
    BypassGovernanceRetention: simS3BypassesGovernance(headers),
  };
}

/**
 * Whether a request asks to get past a governance retention period.
 */
export function simS3BypassesGovernance(headers: Headers): boolean {
  return headers.get("x-amz-bypass-governance-retention") === "true";
}
