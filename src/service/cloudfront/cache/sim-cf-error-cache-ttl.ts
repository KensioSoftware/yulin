import {
  simCloudFrontDefaultErrorCachingMinTtlSec,
  type SimCloudFrontCustomErrorResponse,
} from "../custom-error/sim-cloudfront-custom-error-response.js";
import { simCfCacheControl } from "./sim-cf-cache-control.js";

/**
 * The error statuses CloudFront caches whatever the Origin's headers say.
 */
const cachedErrorStatuses = new Set([404, 414, 500, 501, 502, 503, 504]);

/**
 * The error statuses CloudFront caches where the Origin sent a
 * `Cache-Control: max-age` or `s-maxage` with them.
 */
const conditionallyCachedErrorStatuses = new Set([400, 403, 405, 412, 415]);

/**
 * The error statuses CloudFront does not cache under a `no-store`, `no-cache`
 * or `private`. It ignores all three on the rest.
 */
const uncacheableErrorStatuses = new Set([404, 414, 501]);

interface SimCfErrorCacheTtlProperties {
  /** The status the error is held as, which is the Origin's own. */
  readonly errorStatus: number;

  /** The headers the Origin sent the error with. */
  readonly originHeaders: Headers;

  /**
   * The Distribution's custom error responses, whose `ErrorCachingMinTTL`
   * decides.
   */
  readonly customErrorResponses: readonly SimCloudFrontCustomErrorResponse[];

  /** The Behavior's `MaxTTL`, which caps the time the Origin asks for. */
  readonly maxTtlSec: number;
}

/**
 * How many seconds a Distribution holds an error for. Zero says it holds it
 * not at all.
 *
 * An error is held for the longer of its `ErrorCachingMinTTL` and the
 * `max-age` or `s-maxage` the Origin sent with it, up to `MaxTTL`. Some statuses are held only
 * where the Origin sent one of the two, and a status on neither of CloudFront's
 * lists (a 401 or a 429) is never held.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HTTPStatusCodes.html
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/custom-error-pages-expiration.html
 */
export function simCfErrorCacheTtlSec(
  properties: SimCfErrorCacheTtlProperties,
): number {
  const { errorStatus, originHeaders, customErrorResponses } = properties;
  const control = simCfCacheControl(originHeaders.get("cache-control") ?? "");
  const askedSec = control.sharedMaxAgeSec ?? control.maxAgeSec;

  if (control.uncacheable && uncacheableErrorStatuses.has(errorStatus)) {
    return 0;
  }

  const isCached =
    cachedErrorStatuses.has(errorStatus) ||
    (conditionallyCachedErrorStatuses.has(errorStatus) &&
      askedSec !== undefined);

  return isCached
    ? Math.max(
        Math.min(askedSec ?? 0, properties.maxTtlSec),
        simCfErrorCachingMinTtlSec(errorStatus, customErrorResponses),
      )
    : 0;
}

/**
 * The `ErrorCachingMinTTL` of the custom error response matching a status, or
 * CloudFront's ten seconds where the Distribution has no rule for it.
 */
export function simCfErrorCachingMinTtlSec(
  errorStatus: number,
  customErrorResponses: readonly SimCloudFrontCustomErrorResponse[],
): number {
  return (
    customErrorResponses.find(
      (customErrorResponse) => customErrorResponse.errorCode === errorStatus,
    )?.errorCachingMinTtlSec ?? simCloudFrontDefaultErrorCachingMinTtlSec
  );
}
