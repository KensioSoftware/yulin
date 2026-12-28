import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../../../util/background/background.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  SimIamAllowAllAuth,
  type SimIamInterServiceAuthZ,
} from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimLambdaResourceNotFoundException } from "../../error/sim-lambda.error.js";
import { simLambdaQualifiedFunctionOf } from "../../function/sim-lambda-function-reference.js";
import type { SimLambdaFunctionVersionStore } from "../../function/version/sim-lambda-function-version-store.js";
import type {
  SimLambdaFunction,
  SimLambdaFunctionMap,
  SimLambdaFunctionName,
} from "../../function/sim-lambda-function.js";
import {
  simLambdaFunctionArn,
  simLambdaInvokedFunctionArn,
} from "../../function/sim-lambda-function-configuration.js";
import { InvokeAuthorizer } from "./invoke-authorizer.js";

export interface SimLambdaInvokeTargetsProperties {
  accountRegionScope: SimAwsAccountRegionScope;
  functions: SimLambdaFunctionMap;
  versions: SimLambdaFunctionVersionStore;
  iam?: SimIamInterServiceAuthZ;
  background?: BackgroundScheduler;
}

export interface SimLambdaInvokeOptions {
  readonly caller?: SimAwsCaller;
}

/** The function an invocation request runs, and what the request called it. */
export interface SimLambdaInvokeTarget {
  readonly simFunction: SimLambdaFunction;
  readonly qualifier: string | undefined;
  readonly invokedFunctionArn: string;
}

/**
 * Resolves the function an invocation request names, for a caller allowed to
 * invoke it.
 *
 * The qualifier comes from the request's own `Qualifier` or from the function
 * name it was addressed to, and an alias resolves to the version it points at,
 * or to one of two by weight.
 */
export class SimLambdaInvokeTargets {
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly functions: SimLambdaFunctionMap;
  private readonly versions: SimLambdaFunctionVersionStore;
  private readonly authorizer: InvokeAuthorizer;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimLambdaInvokeTargetsProperties) {
    const {
      iam = new SimIamAllowAllAuth(),
      background = new BackgroundTasks(),
    } = properties;
    this.accountRegionScope = properties.accountRegionScope;
    this.functions = properties.functions;
    this.versions = properties.versions;
    this.authorizer = new InvokeAuthorizer({ iam });
    this.background = background;
  }

  async require(
    input: {
      readonly FunctionName?: string | undefined;
      readonly Qualifier?: string | undefined;
    },
    options?: SimLambdaInvokeOptions,
  ): Promise<SimLambdaInvokeTarget> {
    assertDefined(
      input.FunctionName,
      "InvokeCommand.input.FunctionName required",
    );

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    const { functionName, qualifier } = simLambdaQualifiedFunctionOf(
      input.FunctionName,
      input.Qualifier,
    );
    const functionArn = simLambdaFunctionArn(
      this.accountRegionScope,
      functionName,
      qualifier,
    );
    const simFunction = this.functions.get(
      functionName as SimLambdaFunctionName,
    );

    // Looked up before authorizing, because the resource's own policy is part
    // of what decides the answer, but still reported as missing only after
    // authorization, as AWS orders the two. Authorization is against the
    // resource the request named, so a grant on an alias admits a call through
    // that alias and a grant on the function admits an unqualified call.
    this.authorizer.authorize(
      functionArn,
      options?.caller,
      this.versions.findResource(simFunction, qualifier),
    );

    if (simFunction === undefined) {
      throw new SimLambdaResourceNotFoundException(
        `Function not found: ${functionArn}`,
      );
    }

    return {
      simFunction: this.versions.requireTarget(simFunction, qualifier)
        .simFunction,
      qualifier,
      invokedFunctionArn: simLambdaInvokedFunctionArn(functionArn, qualifier),
    };
  }
}
