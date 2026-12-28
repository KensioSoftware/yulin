import { isRecord } from "../../../../util/type-guard/record.js";
import type {
  SimCloudFrontDefaultCacheBehaviorConfig,
  SimCloudFrontMethodList,
} from "./create-distribution.command.js";
import { normalizeSimCfList } from "./sim-cf-normalize-list.js";

/**
 * Normalize the methods a Behavior allows and caches.
 *
 * The CloudFront API nests `CachedMethods` in `AllowedMethods`. CloudFormation
 * writes the two side by side on the Behavior, each a plain array.
 */
export function normalizeSimCfMethods(
  cacheBehavior: object,
): Pick<SimCloudFrontDefaultCacheBehaviorConfig, "AllowedMethods"> {
  const { AllowedMethods: allowed, CachedMethods: siblingCached } =
    cacheBehavior as Record<string, unknown>;
  const nestedCached = isRecord(allowed) ? allowed["CachedMethods"] : undefined;
  const cached = methodList("CachedMethods", nestedCached ?? siblingCached);

  if (allowed === undefined && cached === undefined) {
    return {};
  }

  return {
    AllowedMethods: {
      ...methodList("AllowedMethods", allowed),
      ...(cached !== undefined && { CachedMethods: cached }),
    },
  };
}

function methodList(
  listName: string,
  value: unknown,
): SimCloudFrontMethodList | undefined {
  return normalizeSimCfList<string>(listName, value);
}
