import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";
import type { SimCfCacheableRequest } from "../../cache/sim-cf-cacheable-request.js";
import { simCfRevalidatedResponse } from "../../cache/sim-cf-revalidated-response.js";
import type { SimCfOriginStage } from "../origin/sim-cf-origin-stage.js";
import {
  simCfOriginContent,
  type SimCfContentRequest,
  type SimCfContentStageResult,
} from "./sim-cf-content.js";
import type { SimCfContentKeeper } from "./sim-cf-content-keeper.js";
import { simCfRevalidationRequest } from "./sim-cf-revalidation-request.js";
import { simCfStaleStandIn } from "./sim-cf-stale-stand-in.js";

/**
 * Answers a request from the Origin, and keeps the answer.
 *
 * An expired entry is revalidated. The Origin is asked whether the object has
 * changed since, and a 304 puts the entry back in service. An Origin answering
 * 5xx leaves the entry in service for as long as it may be served stale.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html
 */
export class SimCfCacheFiller {
  constructor(
    private readonly originStage: SimCfOriginStage,
    private readonly contentKeeper: SimCfContentKeeper,
  ) {}

  /**
   * Read the Origin for a request the cache has no current entry for.
   */
  async readOrigin(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest | undefined,
    stale?: SimCfCacheEntry,
  ): Promise<SimCfContentStageResult> {
    const { request, distribution, behaviour, viewer } = content;
    const revalidation =
      stale === undefined || cacheable?.isRevalidated !== true
        ? undefined
        : simCfRevalidationRequest(request, stale);
    const { clearedCount } = distribution.cache;
    const origin = await this.originStage.fetch(
      revalidation ?? request,
      distribution,
      behaviour,
      viewer.ip,
    );

    if (cacheable === undefined) {
      return simCfOriginContent(
        await this.contentKeeper.withErrorPage(content, origin),
      );
    }

    const standIn = simCfStaleStandIn(content, origin, stale);

    if (standIn !== undefined) {
      return standIn;
    }

    if (
      stale !== undefined &&
      revalidation !== undefined &&
      origin.response.status === 304
    ) {
      const refreshed = {
        ...origin,
        response: simCfRevalidatedResponse(stale.toResponse(), origin.response),
        originStatus: stale.originStatus,
      };
      const response = await this.contentKeeper.keep(
        content,
        cacheable,
        refreshed,
        clearedCount,
      );

      return {
        response,
        originStatus: stale.originStatus,
        cacheStatus: "RefreshHit",
      };
    }

    return simCfOriginContent({
      ...origin,
      response: await this.contentKeeper.keep(
        content,
        cacheable,
        origin,
        clearedCount,
      ),
    });
  }
}
