import type { SimCloudFrontDistribution } from "../../distribution/sim-cloudfront-distribution.js";

/**
 * Add CloudFront to the proxies a message's `Via` header lists.
 *
 * Real CloudFront names the edge server, under a hostname of its own. There is
 * no edge server here, and the Distribution's domain name stands in.
 */
export function addSimCfVia(
  headers: Headers,
  distribution: SimCloudFrontDistribution,
): void {
  headers.append("via", `1.1 ${distribution.domainName} (CloudFront)`);
}
