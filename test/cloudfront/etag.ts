import { assertNonNullable } from "@kensio/smartass";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimCloudFront } from "../../src/service/cloudfront/sim-cloudfront.js";

/**
 * The ETag a write to a Distribution has to carry as its `IfMatch`.
 */
export function distributionETag(
  simCloudFront: SimCloudFront,
  distributionId: string | undefined,
): string {
  assertNonNullable(distributionId);
  const distribution = simCloudFront.getSimDistributionById(distributionId);
  assertNonNullable(distribution);

  return distribution.etag;
}

/**
 * The ETag of a Distribution in the default Account of a simulated AWS.
 */
export function defaultDistributionETag(
  simAws: SimAws,
  distributionId: string,
): string {
  return distributionETag(simAws.cloudFront(), distributionId);
}

/**
 * The ETag a write to a CloudFront Function has to carry as its `IfMatch`.
 */
export function functionETag(
  simCloudFront: SimCloudFront,
  name: string,
): string {
  const found = simCloudFront.getCloudFrontFunctionByName(name);
  assertNonNullable(found);

  return found.config.etag;
}
