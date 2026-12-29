import {
  simCffVersionInStage,
  type SimCloudFrontFunctionStage,
} from "../../cff/sim-cff-stage.js";
import type { SimCloudFrontFunction } from "../../cff/sim-cloudfront-function.js";
import type { SimCfFunctionSummary } from "./sim-cf-function-command.types.js";

/**
 * Describe a Function the way ListFunctions and DescribeFunction both do.
 *
 * The stage comes from the request rather than the Function, because a
 * published Function is in both stages. Each stage answers with the version it
 * holds.
 */
export function simCfFunctionSummary(
  cloudFrontFunction: SimCloudFrontFunction,
  stage: SimCloudFrontFunctionStage,
): SimCfFunctionSummary {
  const { config, keyValueStore } =
    simCffVersionInStage(cloudFrontFunction, stage) ??
    cloudFrontFunction.versions.development;

  return {
    Name: cloudFrontFunction.name,
    Status: cloudFrontFunction.versions.statusIn(stage),
    FunctionConfig: {
      Comment: config.comment,
      Runtime: config.runtime,
      ...(keyValueStore !== undefined && {
        KeyValueStoreAssociations: {
          Quantity: 1,
          Items: [{ KeyValueStoreARN: keyValueStore.arn }],
        },
      }),
    },
    FunctionMetadata: {
      FunctionARN: cloudFrontFunction.arn,
      Stage: stage,
      CreatedTime: config.createdTime,
      LastModifiedTime: config.lastModifiedTime,
    },
  };
}
