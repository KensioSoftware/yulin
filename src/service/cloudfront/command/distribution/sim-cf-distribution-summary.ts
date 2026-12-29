import { simCloudFrontDistributionArn } from "../../distribution/sim-cf-distribution-view.js";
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
    CacheBehaviors: cacheBehaviors,
    CustomErrorResponses: customErrorResponses,
    ...config
  } = distribution.distributionConfig ?? {};

  return {
    ...config,
    Id: distribution.distributionId,
    ARN: simCloudFrontDistributionArn(distribution),
    ETag: distribution.etag,
    Status: distribution.status,
    LastModifiedTime: distribution.lastModifiedTime,
    DomainName: distribution.domainName,
    Aliases: countedList([...distribution.getAlternateDomainNames()]),
    CacheBehaviors: countedList(cacheBehaviors?.Items),
    CustomErrorResponses: countedList(customErrorResponses?.Items),
  };
}

/**
 * Write a list with its length beside it, as CloudFront reports one.
 */
function countedList<T>(items: readonly T[] = []): {
  readonly Quantity: number;
  readonly Items: readonly T[];
} {
  return { Quantity: items.length, Items: items };
}
