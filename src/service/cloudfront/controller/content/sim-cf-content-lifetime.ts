import {
  simCfCacheLifetime,
  type SimCfCacheLifetime,
} from "../../cache/sim-cf-cache-lifetime.js";
import type { SimCfCacheableRequest } from "../../cache/sim-cf-cacheable-request.js";
import { simCfErrorCacheTtlSec } from "../../cache/sim-cf-error-cache-ttl.js";
import type { SimCfOriginStageResult } from "../origin/sim-cf-origin-stage.js";
import type { SimCfContentRequest } from "./sim-cf-content.js";

/**
 * The statuses answering a question the viewer asked about its own copy, or
 * about part of the object. Neither one is the object.
 */
export const simCfPartialStatuses: ReadonlySet<number> = new Set([206, 304]);

/**
 * How long an answer from the Origin may be held, or none where it is not held
 * at all.
 */
export function simCfContentLifetime(
  { distribution }: SimCfContentRequest,
  { policy }: SimCfCacheableRequest,
  origin: SimCfOriginStageResult,
): SimCfCacheLifetime | undefined {
  const { response } = origin;
  const status = simCfHeldStatus(origin);

  if (simCfPartialStatuses.has(status)) {
    return undefined;
  }

  if (status < 400) {
    const now = distribution.background.now();

    return simCfCacheLifetime({ response, policy, now });
  }

  const ttlSec = simCfErrorCacheTtlSec({
    errorStatus: status,
    originHeaders: response.headers,
    customErrorResponses: distribution.customErrorResponses,
    maxTtlSec: policy.maxTtlSec,
  });

  return ttlSec > 0
    ? { ttlSec, staleWhileRevalidateSec: 0, staleIfErrorSec: 0 }
    : undefined;
}

/**
 * The status an answer is held as.
 *
 * An Origin's error is held as the error it was, whatever an origin-response
 * function made of it. An error only that function made has no Origin error
 * behind it, and its own status stands in.
 */
export function simCfHeldStatus(origin: SimCfOriginStageResult): number {
  return origin.originStatus >= 400
    ? origin.originStatus
    : origin.response.status;
}
