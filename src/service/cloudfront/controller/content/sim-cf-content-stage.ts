import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";
import {
  simCfCacheableRequest,
  type SimCfCacheableRequest,
} from "../../cache/sim-cf-cacheable-request.js";
import type { SimCfCacheFiller } from "./sim-cf-cache-filler.js";
import {
  simCfEntryContent,
  type SimCfContentRequest,
  type SimCfContentStageResult,
} from "./sim-cf-content.js";
import { simCfBackgroundRequest } from "./sim-cf-revalidation-request.js";
import { simCfViewerConditionResponse } from "./sim-cf-viewer-condition.js";

/**
 * Answers a request from the Distribution's cache, or from the Origin.
 *
 * This is CloudFront's cache lookup. A key the cache holds unexpired is
 * answered with the Origin left unread, and so is one it may serve stale while
 * it fetches a fresh answer in the background. Everything else goes to the
 * Origin through `SimCfCacheFiller`.
 */
export class SimCfContentStage {
  constructor(private readonly cacheFiller: SimCfCacheFiller) {}

  /**
   * Answer one request, reading the Origin only where the cache cannot.
   */
  async serve(content: SimCfContentRequest): Promise<SimCfContentStageResult> {
    const cacheable = simCfCacheableRequest(content);

    if (cacheable === undefined) {
      return await this.cacheFiller.readOrigin(content, undefined);
    }

    const entry = content.distribution.cache.entry(cacheable.key);

    // The viewer's conditional headers travel to the Origin, which has compared
    // its answer with the viewer's copy.
    if (entry === undefined) {
      return await this.cacheFiller.readOrigin(content, cacheable);
    }

    const answer = await this.answer(content, cacheable, entry);

    // An answer from the entry has not been compared, and neither has one the
    // Origin gave to a request carrying the entry's conditions.
    return answer.originStatus >= 400
      ? answer
      : {
          ...answer,
          response: simCfViewerConditionResponse(
            content.request,
            answer.response,
          ),
        };
  }

  /**
   * Answer a request the cache holds an entry for, expired or not.
   */
  private async answer(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest,
    entry: SimCfCacheEntry,
  ): Promise<SimCfContentStageResult> {
    const { background } = content.distribution;
    const now = background.now();

    if (entry.servesAlone(now)) {
      return simCfEntryContent(entry, now);
    }

    if (entry.servesWhileRevalidating(now)) {
      this.refreshInBackground(content, cacheable, entry);

      return simCfEntryContent(entry, now);
    }

    return await this.cacheFiller.readOrigin(content, cacheable, entry);
  }

  private refreshInBackground(
    content: SimCfContentRequest,
    cacheable: SimCfCacheableRequest,
    entry: SimCfCacheEntry,
  ): void {
    const request = simCfBackgroundRequest(content.request);
    const revalidation = entry.revalidation(async () => {
      await this.cacheFiller.readOrigin(
        { ...content, request },
        cacheable,
        entry,
      );
    });

    if (revalidation !== undefined) {
      content.distribution.background.schedule(revalidation);
    }
  }
}
