import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";
import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";
import type { SimCfCacheStatus } from "../../cache/sim-cf-cache-status.js";
import type { SimCloudFrontDistribution } from "../../distribution/sim-cloudfront-distribution.js";
import type { SimCloudFront } from "../../sim-cloudfront.js";
import type { SimCfViewer } from "../edge-headers/sim-cf-viewer.js";
import type { SimCfOriginStageResult } from "../origin/sim-cf-origin-stage.js";

/**
 * One request, and everything the content stage needs to answer it.
 */
export interface SimCfContentRequest {
  readonly request: Request;
  readonly cloudFront: SimCloudFront;
  readonly distribution: SimCloudFrontDistribution;
  readonly behaviour: SimCloudFrontBehavior;

  /**
   * The edge the request arrived at, whose cache answers it.
   */
  readonly edgeId: string;

  /**
   * The viewer, whose address an origin event reports as `clientIp`.
   */
  readonly viewer: SimCfViewer;
}

/**
 * What the content stage produced, and what produced it.
 */
export interface SimCfContentStageResult {
  readonly response: Response;

  /**
   * The status the Origin answered with, now or when the cache entry being
   * served was stored.
   */
  readonly originStatus: number;

  /**
   * What answered, which the pipeline reports to the viewer in `X-Cache`.
   */
  readonly cacheStatus: SimCfCacheStatus;
}

/**
 * The content a cache entry answers with, stale or not.
 */
export function simCfEntryContent(
  entry: SimCfCacheEntry,
  now: Date,
): SimCfContentStageResult {
  return {
    response: entry.toAgedResponse(now),
    originStatus: entry.originStatus,
    cacheStatus: entry.originStatus >= 400 ? "Error" : "Hit",
  };
}

/**
 * The content the Origin answered with, or an origin-request function in its
 * place.
 */
export function simCfOriginContent(
  origin: SimCfOriginStageResult,
): SimCfContentStageResult {
  const { response, originStatus } = origin;
  const answered = originStatus >= 400 ? "Error" : "Miss";

  return {
    response,
    originStatus,
    cacheStatus: origin.isGenerated ? "LambdaGeneratedResponse" : answered,
  };
}
