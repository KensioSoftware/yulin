import type { SimCfCacheableRequest } from "../../cache/sim-cf-cacheable-request.js";
import type { SimCfCustomErrorResponder } from "../error/sim-cf-custom-error-responder.js";
import type { SimCfOriginStageResult } from "../origin/sim-cf-origin-stage.js";
import type { SimCfContentRequest } from "./sim-cf-content.js";
import {
  simCfContentLifetime,
  simCfHeldStatus,
  simCfPartialStatuses,
} from "./sim-cf-content-lifetime.js";

/**
 * Puts what the Origin answered into the Distribution's cache, as the page a
 * viewer is served.
 */
export class SimCfContentKeeper {
  constructor(
    private readonly customErrorResponder: SimCfCustomErrorResponder,
  ) {}

  /**
   * Store what the Origin answered for as long as it may be held, and hand
   * back the response to carry on with.
   *
   * An answer whose key was invalidated while the Origin was being read is
   * passed on without being stored.
   */
  async keep(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest,
    origin: SimCfOriginStageResult,
    clearedCount: number,
  ): Promise<Response> {
    const { cache } = content.distribution;
    const lifetime = simCfContentLifetime(content, cacheable, origin);
    const { response } = await this.withErrorPage(content, origin);

    if (cache.isClearedSince(clearedCount, cacheable.key)) {
      return response;
    }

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

  /**
   * The Origin's answer with the Distribution's custom error page in place of
   * an error it has one for.
   */
  async withErrorPage(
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
