import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";
import type { SimCfCacheableRequest } from "../../cache/sim-cf-cacheable-request.js";
import { simCfRevalidatedResponse } from "../../cache/sim-cf-revalidated-response.js";
import type { SimCfCustomErrorResponder } from "../error/sim-cf-custom-error-responder.js";
import type {
  SimCfOriginStage,
  SimCfOriginStageResult,
} from "../origin/sim-cf-origin-stage.js";
import {
  simCfOriginContent,
  type SimCfContentRequest,
  type SimCfContentStageResult,
} from "./sim-cf-content.js";
import {
  simCfContentLifetime,
  simCfHeldStatus,
  simCfPartialStatuses,
} from "./sim-cf-content-lifetime.js";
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
    private readonly customErrorResponder: SimCfCustomErrorResponder,
  ) {}

  /**
   * Read the Origin for a request the cache has no current entry for.
   */
  async readOrigin(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest | undefined,
    stale?: SimCfCacheEntry,
  ): Promise<SimCfContentStageResult> {
    const { request, distribution, behaviour } = content;
    const revalidation =
      stale === undefined || cacheable?.isRevalidated !== true
        ? undefined
        : simCfRevalidationRequest(request, stale);
    const origin = await this.originStage.fetch(
      revalidation ?? request,
      distribution,
      behaviour,
    );

    if (cacheable === undefined) {
      return simCfOriginContent(await this.withErrorPage(content, origin));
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
      const response = await this.keep(content, cacheable, {
        ...origin,
        response: simCfRevalidatedResponse(stale.toResponse(), origin.response),
        originStatus: stale.originStatus,
      });

      return {
        response,
        originStatus: stale.originStatus,
        cacheStatus: "RefreshHit",
      };
    }

    return simCfOriginContent({
      ...origin,
      response: await this.keep(content, cacheable, origin),
    });
  }

  /**
   * Store what the Origin answered for as long as it may be held, and hand
   * back the response to carry on with.
   */
  private async keep(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest,
    origin: SimCfOriginStageResult,
  ): Promise<Response> {
    const { cache } = content.distribution;
    const lifetime = simCfContentLifetime(content, cacheable, origin);
    const { response } = await this.withErrorPage(content, origin);

    if (lifetime !== undefined) {
      return await cache.store(cacheable.key, {
        response,
        originStatus: simCfHeldStatus(origin),
        lifetime,
      });
    }

    // An answer that is not kept still replaces the entry it was asked for in
    // place of. A 304 to a viewer's own condition says nothing about the entry.
    if (!simCfPartialStatuses.has(response.status)) {
      cache.forget(cacheable.key);
    }

    return response;
  }

  private async withErrorPage(
    { request, distribution }: SimCfContentRequest,
    origin: SimCfOriginStageResult,
  ): Promise<SimCfOriginStageResult> {
    return {
      ...origin,
      response: await this.customErrorResponder.apply(
        request,
        distribution,
        origin.response,
      ),
    };
  }
}
