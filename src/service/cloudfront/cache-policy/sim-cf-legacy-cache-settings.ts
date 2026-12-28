import type {
  SimCloudFrontDefaultCacheBehaviorConfig,
  SimCloudFrontForwardedValues,
} from "../command/create-distribution/create-distribution.command.js";
import { assertConsistentQuantity } from "../command/sim-cf-list-quantity.js";
import { SimCfForwardedToOrigin } from "../origin-request-policy/sim-cf-forwarded-to-origin.js";
import { SimCfOriginRequestForwarding } from "../origin-request-policy/sim-cf-origin-request-forwarding.js";
import { SimCloudFrontCacheKey } from "./sim-cf-cache-key.js";
import { SimCloudFrontCachePolicy } from "./sim-cf-cache-policy.js";

/**
 * The viewer headers CloudFront takes off an Origin request under the legacy
 * settings, unless `ForwardedValues` names them. `Authorization` and
 * `User-Agent` have rules of their own.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
 */
const removedHeaders = [
  "accept",
  "accept-charset",
  "accept-encoding",
  "accept-language",
  "connection",
  "cookie",
  "expect",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "referer",
  "te",
  "trailer",
  "upgrade",
  "user-agent",
  "x-forwarded-proto",
  "x-http-method-override",
  "x-real-ip",
];

/**
 * The cache settings of a Behavior naming no cache policy.
 *
 * `ForwardedValues` and the three TTLs beside it are what CloudFront read
 * before cache policies existed, and it still reads them. They are held as the
 * cache policy they amount to. The rest of the simulation caches on them the
 * way it caches on any other.
 *
 * https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_ForwardedValues.html
 */
export class SimCfLegacyCacheSettings {
  /** The policy these settings amount to. */
  public readonly cachePolicy: SimCloudFrontCachePolicy;

  private readonly forwardsEveryHeader: boolean;

  constructor(
    private readonly forwardedValues: SimCloudFrontForwardedValues,
    private readonly cachedMethods: ReadonlySet<string>,
    ttls: Pick<
      SimCloudFrontDefaultCacheBehaviorConfig,
      "MinTTL" | "DefaultTTL" | "MaxTTL"
    >,
  ) {
    assertConsistentQuantity("Headers", forwardedValues.Headers);
    assertConsistentQuantity(
      "QueryStringCacheKeys",
      forwardedValues.QueryStringCacheKeys,
    );
    assertConsistentQuantity(
      "WhitelistedNames",
      forwardedValues.Cookies?.WhitelistedNames,
    );

    const headers = forwardedValues.Headers?.Items ?? [];

    this.forwardsEveryHeader = headers.includes("*");
    this.cachePolicy = new SimCloudFrontCachePolicy({
      name: "ForwardedValues",
      ...(ttls.MinTTL !== undefined && { minTtlSec: ttls.MinTTL }),
      ...(ttls.DefaultTTL !== undefined && { defaultTtlSec: ttls.DefaultTTL }),
      ...(ttls.MaxTTL !== undefined && { maxTtlSec: ttls.MaxTTL }),
      // Forwarding every header sends every request to the Origin, whatever
      // the TTLs say.
      ...(this.forwardsEveryHeader && { maxTtlSec: 0 }),
      cacheKey: legacyCacheKey(forwardedValues, headers),
    });
  }

  /**
   * What a request made with this method carries to the Origin.
   *
   * CloudFront takes `Authorization` off a request whose answer it could cache
   * and leaves it on the rest.
   */
  forwardedToOrigin(method: string): SimCfForwardedToOrigin {
    const removed = this.cachedMethods.has(method)
      ? [...removedHeaders, "authorization"]
      : removedHeaders;
    const forwarding = new SimCfOriginRequestForwarding({
      queryStringBehavior:
        this.forwardedValues.QueryString === true ? "all" : "none",
      headerBehavior: "allExcept",
      // Forwarding every header leaves the cookies to their own setting.
      headers: this.forwardsEveryHeader ? ["cookie"] : removed,
    });

    return new SimCfForwardedToOrigin({
      cacheKey: this.cachePolicy.cacheKey,
      forwarding,
    });
  }
}

/**
 * The cache key `ForwardedValues` amounts to.
 *
 * `QueryStringCacheKeys` narrows what is keyed on, and every query string is
 * forwarded all the same.
 */
function legacyCacheKey(
  forwardedValues: SimCloudFrontForwardedValues,
  headers: readonly string[],
): SimCloudFrontCacheKey {
  const queryStrings = forwardedValues.QueryStringCacheKeys?.Items ?? [];
  const keyedQueryStrings = queryStrings.length === 0 ? "all" : "whitelist";

  return new SimCloudFrontCacheKey({
    cookieBehavior: forwardedValues.Cookies?.Forward ?? "none",
    cookies: forwardedValues.Cookies?.WhitelistedNames?.Items ?? [],
    hasCookieWildcards: true,
    headerBehavior: headers.length === 0 ? "none" : "whitelist",
    headers,
    queryStringBehavior:
      forwardedValues.QueryString === true ? keyedQueryStrings : "none",
    queryStrings,
    ...(!namesAcceptEncoding(headers) && {
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    }),
  });
}

/**
 * Whether the settings carry the viewer's own `Accept-Encoding`. CloudFront
 * sends a normalized one otherwise.
 */
function namesAcceptEncoding(headers: readonly string[]): boolean {
  return headers.some(
    (header) => header === "*" || header.toLowerCase() === "accept-encoding",
  );
}
