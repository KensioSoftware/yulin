import type { SimCloudFrontDefaultCacheBehaviorConfig } from "./create-distribution.command.js";
import { normalizeSimCfList } from "./sim-cf-normalize-list.js";

/**
 * Normalize a Behavior's `ForwardedValues`, whose three lists CloudFormation
 * writes as plain arrays.
 */
export function normalizeSimCfForwardedValues(
  cacheBehavior: Pick<
    SimCloudFrontDefaultCacheBehaviorConfig,
    "ForwardedValues"
  >,
): Pick<SimCloudFrontDefaultCacheBehaviorConfig, "ForwardedValues"> {
  const { ForwardedValues: forwardedValues } = cacheBehavior;

  if (forwardedValues === undefined) {
    return {};
  }

  const { Cookies: cookies } = forwardedValues;

  const normalized = {
    ...forwardedValues,
    QueryStringCacheKeys: normalizeSimCfList<string>(
      "QueryStringCacheKeys",
      forwardedValues.QueryStringCacheKeys,
    ),
    Headers: normalizeSimCfList<string>("Headers", forwardedValues.Headers),
    Cookies:
      cookies === undefined
        ? undefined
        : {
            ...cookies,
            WhitelistedNames: normalizeSimCfList<string>(
              "WhitelistedNames",
              cookies.WhitelistedNames,
            ),
          },
  };

  return { ForwardedValues: normalized };
}
