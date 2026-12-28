import { randomBytes } from "node:crypto";

/**
 * The header CloudFront names a request in, on the Origin request and on the
 * viewer's response.
 */
export const simCfRequestIdHeaderName = "x-amz-cf-id";

/**
 * Make the opaque ID CloudFront gives one request, in the shape CloudFront
 * writes it.
 */
export function makeSimCfRequestId(): string {
  return `${randomBytes(40).toString("base64url")}==`;
}
