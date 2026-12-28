import type { SimLambdaFunction } from "../sim-lambda-function.js";
import type { SimLambdaFunctionProperties } from "../sim-lambda-function.type.js";

/**
 * The members a published version takes from the function as it stands.
 *
 * The tags and the reserved concurrency are the function's own, shared with
 * every version of it. The rest are copied, and stay as they were when the
 * version was published.
 */
export function simLambdaPublishableMembers(
  simFunction: SimLambdaFunction,
): Omit<SimLambdaFunctionProperties, "name"> {
  return {
    roleArn: simFunction.roleArn,
    handlerName: simFunction.handlerName,
    runtimeName: simFunction.runtimeName,
    timeoutSeconds: simFunction.timeoutSeconds,
    memorySizeMb: simFunction.memorySizeMb,
    environment: simFunction.environment,
    deadLetterTargetArn: simFunction.deadLetterTargetArn,
    settings: simFunction.settings,
    tags: simFunction.tags,
    concurrency: simFunction.concurrency,
  };
}
