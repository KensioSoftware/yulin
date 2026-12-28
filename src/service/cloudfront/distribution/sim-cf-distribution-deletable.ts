import { SimCloudFrontDistributionNotDisabled } from "../error/sim-cloudfront.error.js";
import type { SimCloudFrontDistribution } from "./sim-cloudfront-distribution.js";

/**
 * Refuse to delete a Distribution that is still serving.
 *
 * CloudFront wants the Distribution disabled, and then wants the disable
 * deployed. The sequence is UpdateDistribution with `Enabled: false`, a wait
 * for `Deployed`, and DeleteDistribution.
 */
export function assertSimCfDistributionDeletable({
  distributionId,
  enabled,
  status,
}: SimCloudFrontDistribution): void {
  if (enabled) {
    throw new SimCloudFrontDistributionNotDisabled(
      `Sim CloudFront Distribution ${distributionId} is enabled, so it cannot be deleted. Disable it with UpdateDistribution first.`,
    );
  }

  if (status !== "Deployed") {
    throw new SimCloudFrontDistributionNotDisabled(
      `Sim CloudFront Distribution ${distributionId} is still deploying the update that disabled it. Wait for its status to be Deployed, then delete it.`,
    );
  }
}
