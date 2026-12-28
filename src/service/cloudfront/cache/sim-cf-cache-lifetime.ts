import type { SimCloudFrontCachePolicy } from "../cache-policy/sim-cf-cache-policy.js";
import { simCfCacheControl } from "./sim-cf-cache-control.js";
import { simCfCacheTtlSec } from "./sim-cf-cache-ttl.js";

/**
 * How long a Distribution holds an answer, and what it may still do with the
 * answer afterwards.
 */
export interface SimCfCacheLifetime {
  /** The seconds the answer is served for with the Origin left unread. */
  readonly ttlSec: number;

  /**
   * The seconds after that the answer is served for while a fresh one is
   * fetched in the background.
   */
  readonly staleWhileRevalidateSec: number;

  /**
   * The seconds after its TTL the answer is served for in place of a 5xx from
   * the Origin.
   */
  readonly staleIfErrorSec: number;
}

interface SimCfCacheLifetimeProperties {
  readonly response: Response;
  readonly policy: SimCloudFrontCachePolicy;
  readonly now: Date;
}

/**
 * How long a Distribution holds an answer that is no error, or none where it
 * stores nothing.
 *
 * `MaxTTL` bounds the stale windows as well as the TTL, counted from when the
 * answer was stored. CloudFront says a stale object leaves the edge cache at
 * that point whatever its directives ask for. An answer without
 * `stale-if-error` is served in place of a 5xx for as long as `MaxTTL` allows.
 *
 * An answer with a TTL of zero is stored where a later request can use it. That
 * takes an `ETag` or a `Last-Modified` to revalidate it by, or a stale
 * directive allowing it to be served.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html
 */
export function simCfCacheLifetime(
  properties: SimCfCacheLifetimeProperties,
): SimCfCacheLifetime | undefined {
  const { response, policy } = properties;
  const control = simCfCacheControl(
    response.headers.get("cache-control") ?? "",
  );
  const ttlSec = simCfCacheTtlSec(properties);

  if (ttlSec <= 0 && control.uncacheable) {
    return undefined;
  }

  const staleLimitSec = Math.max(0, policy.maxTtlSec - ttlSec);
  const servesOnErrorUnasked = ttlSec > 0 && !control.uncacheable;
  const lifetime = {
    ttlSec,
    staleWhileRevalidateSec: Math.min(
      control.staleWhileRevalidateSec ?? 0,
      staleLimitSec,
    ),
    staleIfErrorSec: Math.min(
      control.staleIfErrorSec ?? (servesOnErrorUnasked ? staleLimitSec : 0),
      staleLimitSec,
    ),
  };

  return isWorthStoring(lifetime, response.headers) ? lifetime : undefined;
}

function isWorthStoring(
  lifetime: SimCfCacheLifetime,
  headers: Headers,
): boolean {
  return (
    lifetime.ttlSec > 0 ||
    lifetime.staleWhileRevalidateSec > 0 ||
    lifetime.staleIfErrorSec > 0 ||
    headers.has("etag") ||
    headers.has("last-modified")
  );
}
