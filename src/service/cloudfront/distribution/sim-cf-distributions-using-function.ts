import type { SimArn } from "../../aws/arn.js";
import type { SimCloudFrontFunction } from "../cff/sim-cloudfront-function.js";
import { SimCloudFrontFunctionInUse } from "../error/sim-cf-write-refusal.error.js";
import type {
  SimCloudFrontDistribution,
  SimCloudFrontDistributionId,
} from "./sim-cloudfront-distribution.js";

type SimCfDistributionMap = ReadonlyMap<
  SimCloudFrontDistributionId,
  SimCloudFrontDistribution
>;

/**
 * Refuse to delete a Function that a Distribution runs.
 */
export function assertSimCfFunctionNotInUse(
  distributions: SimCfDistributionMap,
  { name, arn }: SimCloudFrontFunction,
): void {
  const users = distributionsUsingFunction(distributions, arn);

  if (users.length > 0) {
    throw new SimCloudFrontFunctionInUse(
      `Sim CloudFront Function ${name} is associated with Distribution ${users.join(", ")}`,
    );
  }
}

/**
 * The IDs of the Distributions with a cache Behavior that runs a Function.
 */
function distributionsUsingFunction(
  distributions: SimCfDistributionMap,
  functionArn: SimArn,
): readonly string[] {
  return distributions
    .values()
    .filter(({ distributionConfig: config }) =>
      [config?.DefaultCacheBehavior, ...(config?.CacheBehaviors?.Items ?? [])]
        .flatMap((behavior) => behavior?.FunctionAssociations?.Items ?? [])
        .some((association) => association.FunctionARN === functionArn),
    )
    .map((distribution) => distribution.distributionId as string)
    .toArray();
}
