import {
  simCloudFrontDistributionArn,
  simCloudFrontDomainName,
} from "../../distribution/sim-cf-distribution-view.js";
import type { SimCloudFrontDistribution } from "../../distribution/sim-cloudfront-distribution.js";
import type { SimCfDistributionSummary } from "./sim-cf-distribution-read.types.js";

/**
 * Describe a Distribution the way ListDistributions does.
 *
 * The summary leaves out the two config fields CloudFront leaves out of it. A
 * list CloudFront always reports says it is empty where the config named none.
 */
export function simCfDistributionSummary(
  distribution: SimCloudFrontDistribution,
): SimCfDistributionSummary {
  const {
    CallerReference: _callerReference,
    DefaultRootObject: _defaultRootObject,
    ...config
  } = distribution.distributionConfig ?? {};
  const aliases = [...distribution.getAlternateDomainNames()];

  return {
    ...config,
    Id: distribution.distributionId,
    ARN: simCloudFrontDistributionArn(distribution),
    ETag: distribution.etag,
    Status: distribution.status,
    LastModifiedTime: distribution.lastModifiedTime,
    DomainName: simCloudFrontDomainName(distribution),
    Aliases: { Quantity: aliases.length, Items: aliases },
  };
}
