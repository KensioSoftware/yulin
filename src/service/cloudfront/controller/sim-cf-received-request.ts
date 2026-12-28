import type { SimCloudFrontDistribution } from "../distribution/sim-cloudfront-distribution.js";
import type { SimCloudFront } from "../sim-cloudfront.js";
import type { SimCfViewer } from "./edge-headers/sim-cf-viewer.js";

/**
 * A viewer request that has found its Distribution.
 */
export interface SimCfReceivedRequest {
  readonly request: Request;
  readonly edgeId: string;
  readonly viewer: SimCfViewer;
  readonly cloudFront: SimCloudFront;
  readonly distribution: SimCloudFrontDistribution;
}
