import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimLambdaFunction } from "../../function/sim-lambda-function.js";
import type { SimLambda } from "../../sim-lambda.js";
import type { SimCfnLambdaFunctionProperties } from "./sim-cfn-lambda-function-properties-parser.js";

/**
 * Reserve the concurrency an AWS::Lambda::Function states, once the function
 * exists.
 *
 * CloudFormation sets `ReservedConcurrentExecutions` with
 * PutFunctionConcurrency after creating the function, so the reservation is
 * authorized and limited as that request is. A function stating none is left
 * unreserved.
 */
export async function simCfnLambdaReserveConcurrency(
  lambda: SimLambda,
  functionProperties: SimCfnLambdaFunctionProperties,
  options?: SimCfnResourceCallerOptions,
): Promise<void> {
  const { functionName, reservedConcurrentExecutions } = functionProperties;

  if (reservedConcurrentExecutions === undefined) {
    return;
  }

  await lambda.putFunctionConcurrency(
    {
      input: {
        FunctionName: functionName,
        ReservedConcurrentExecutions: reservedConcurrentExecutions,
      },
    },
    options,
  );
}

/**
 * Set the recursive loop detection an AWS::Lambda::Function states, which
 * CreateFunction has no member for.
 */
async function simCfnLambdaSetRecursiveLoop(
  lambda: SimLambda,
  functionProperties: SimCfnLambdaFunctionProperties,
  options?: SimCfnResourceCallerOptions,
): Promise<void> {
  const { functionName, recursiveLoop } = functionProperties;

  if (recursiveLoop !== undefined) {
    await lambda.putFunctionRecursionConfig(
      { input: { FunctionName: functionName, RecursiveLoop: recursiveLoop } },
      options,
    );
  }
}

/**
 * Finish creating a template function once CreateFunction has made it, by
 * making the requests its other settings take, and answer with the function.
 *
 * A request that is refused fails the Resource, and CloudFormation rolls
 * the function it made back. Leaving it in place would leave a function no
 * Resource owns, which a retried deployment would collide with by name.
 */
export async function simCfnLambdaCreatedFunction(
  lambda: SimLambda,
  functionProperties: SimCfnLambdaFunctionProperties,
  options?: SimCfnResourceCallerOptions,
): Promise<SimLambdaFunction> {
  try {
    await simCfnLambdaReserveConcurrency(lambda, functionProperties, options);
    await simCfnLambdaSetRecursiveLoop(lambda, functionProperties, options);
  } catch (error) {
    // Settled rather than awaited outright, so a rollback that fails too
    // leaves the refusal as the error the deployment reports.
    await Promise.allSettled([
      lambda.deleteFunction(
        { input: { FunctionName: functionProperties.functionName } },
        options,
      ),
    ]);

    throw error;
  }

  const simFunction = lambda.getSimFunctionByName(
    functionProperties.functionName,
  );
  assertDefined(
    simFunction,
    `Sim Lambda function ${functionProperties.functionName} after CloudFormation creation`,
  );

  return simFunction;
}
