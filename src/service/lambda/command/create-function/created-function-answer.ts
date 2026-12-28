import type { SimLambdaFunctionConfiguration } from "../../function/sim-lambda-function-configuration.js";
import type { SimLambdaFunction } from "../../function/sim-lambda-function.js";
import type { SimLambdaFunctionVersionStore } from "../../function/version/sim-lambda-function-version-store.js";
import type { CreateFunctionInput } from "./create-function-input.js";

/**
 * The configuration CreateFunction answers with: the version `Publish` made,
 * or the function itself.
 */
export function createdFunctionAnswer(
  simFunction: SimLambdaFunction,
  input: CreateFunctionInput,
  versions: SimLambdaFunctionVersionStore,
): SimLambdaFunctionConfiguration {
  const described = input.publish ? versions.publish(simFunction) : simFunction;

  return described.configuration();
}
