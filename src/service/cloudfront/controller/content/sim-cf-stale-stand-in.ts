import type { SimCfCacheEntry } from "../../cache/sim-cf-cache-entry.js";
import { simCfErrorCachingMinTtlSec } from "../../cache/sim-cf-error-cache-ttl.js";
import type { SimCfOriginStageResult } from "../origin/sim-cf-origin-stage.js";
import {
  simCfEntryContent,
  type SimCfContentRequest,
  type SimCfContentStageResult,
} from "./sim-cf-content.js";

/**
 * The stale entry served in place of an Origin's 5xx, or none where the Origin
 * did not fail or the entry is past serving.
 */
export function simCfStaleStandIn(
  { distribution }: SimCfContentRequest,
  { originStatus }: SimCfOriginStageResult,
  stale: SimCfCacheEntry | undefined,
): SimCfContentStageResult | undefined {
  const now = distribution.background.now();

  if (originStatus < 500 || stale?.servesOnError(now) !== true) {
    return undefined;
  }

  stale.holdForError(
    now,
    simCfErrorCachingMinTtlSec(originStatus, distribution.customErrorResponses),
  );

  return simCfEntryContent(stale, now);
}
