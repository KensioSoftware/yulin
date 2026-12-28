import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimCloudFrontDistributionConfig } from "../create-distribution/create-distribution.command.js";
import type { SimCfPageRequest } from "../sim-cf-page.js";

/**
 * Minimal structural sim CloudFront GetDistributionConfig command.
 */
export interface SimGetDistributionConfigCommand {
  readonly input: { readonly Id?: string | undefined };
}

/**
 * Minimal structural sim CloudFront GetDistributionConfig output.
 */
export interface SimGetDistributionConfigCommandOutput {
  readonly DistributionConfig?: SimCloudFrontDistributionConfig | undefined;
  readonly ETag: string;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudFront ListDistributions command.
 */
export interface SimListDistributionsCommand {
  readonly input: SimCfPageRequest;
}

/**
 * One Distribution as a listing reports it, with its config written beside its
 * ID and status.
 */
export interface SimCfDistributionSummary extends Omit<
  SimCloudFrontDistributionConfig,
  "CallerReference" | "DefaultRootObject"
> {
  readonly Id: string;
  readonly ARN: string;
  readonly ETag: string;
  readonly Status: string;
  readonly LastModifiedTime: Date;
  readonly DomainName: string;
}

/**
 * Minimal structural sim CloudFront ListDistributions output.
 */
export interface SimListDistributionsCommandOutput {
  readonly DistributionList: {
    readonly Marker: string;
    readonly NextMarker?: string;
    readonly MaxItems: number;
    readonly IsTruncated: boolean;
    readonly Quantity: number;
    readonly Items: readonly SimCfDistributionSummary[];
  };
  readonly $metadata: SimResponseMetadata;
}
