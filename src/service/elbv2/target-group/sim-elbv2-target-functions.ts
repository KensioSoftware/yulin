import type { SimAwsAccountRegionContainer } from "../../aws/sim-aws-account-region-scope.js";
import { simScopeIamAuthZ } from "../../iam/authorize/sim-iam-region-auth-z.js";
import { SimLambdaServiceInvokeAuthorizer } from "../../lambda/command/authorize/sim-lambda-service-invoke-authorizer.js";
import { parseSimLambdaFunctionArn } from "../../lambda/function/sim-lambda-function-arn-parts.js";
import type { SimLambdaFunctionTarget } from "../../lambda/function/version/sim-lambda-function-target.js";
import {
  SimElbV2AccessDeniedException,
  SimElbV2TargetFunctionNotFoundException,
} from "../error/sim-elbv2.error.js";

/**
 * The service principal Elastic Load Balancing invokes a Lambda function as.
 */
export const simElbV2ServicePrincipal = "elasticloadbalancing.amazonaws.com";

/**
 * The Lambda functions a target group can hold: those in its own Account and
 * Region.
 *
 * Real ELB takes a function from nowhere else, so one scope is all this reads.
 * Registering a function and invoking it both come here, and both therefore
 * agree on what an ARN names and on whether the load balancer may invoke it.
 */
export class SimElbV2TargetFunctions {
  private readonly scope: SimAwsAccountRegionContainer;

  constructor(scope: SimAwsAccountRegionContainer) {
    this.scope = scope;
  }

  /**
   * Find the function, version or alias an ARN names.
   *
   * An alias is followed each time it is asked about, so moving one to another
   * version moves the target group that holds it.
   */
  find(functionArn: string): SimLambdaFunctionTarget | undefined {
    const parts = parseSimLambdaFunctionArn(functionArn);
    const { accountId, regionName } = this.scope.accountRegionScope;

    if (parts?.accountId !== accountId || parts.regionName !== regionName) {
      return undefined;
    }

    return this.scope
      .lambda()
      .getSimFunctionTarget(parts.functionName, parts.qualifier);
  }

  /**
   * Whether the function's resource policy lets the load balancer invoke it for
   * a target group.
   *
   * The target group is supplied as `AWS:SourceArn` and its Account as
   * `AWS:SourceAccount`, the two conditions the ELB documentation recommends. A
   * permission granted for one target group does not open another. A grant on an
   * alias admits a target group holding that alias, and a grant on the function
   * admits one holding the function.
   */
  mayInvoke(target: SimLambdaFunctionTarget, targetGroupArn: string): boolean {
    return !new SimLambdaServiceInvokeAuthorizer({
      iam: simScopeIamAuthZ(this.scope),
    }).authorize({
      resource: target.resource,
      servicePrincipal: simElbV2ServicePrincipal,
      sourceArn: targetGroupArn,
      sourceAccount: this.scope.accountRegionScope.accountId,
    }).isDenied;
  }

  /**
   * Refuse to register a function that is not here, or that the load balancer
   * may not invoke.
   *
   * https://docs.aws.amazon.com/elasticloadbalancing/latest/application/lambda-functions.html
   */
  assertRegistrable(functionArn: string, targetGroupArn: string): void {
    const target = this.find(functionArn);

    if (target === undefined) {
      const { accountId, regionName } = this.scope.accountRegionScope;

      throw new SimElbV2TargetFunctionNotFoundException(
        `Target '${functionArn}' names no Lambda function in account ` +
          `${accountId} and region ${regionName}. A target group takes a ` +
          `function from its own account and region.`,
      );
    }

    if (!this.mayInvoke(target, targetGroupArn)) {
      throw new SimElbV2AccessDeniedException(
        `elasticloadbalancing principal does not have permission to invoke ` +
          `${functionArn} from target group ${targetGroupArn}`,
      );
    }
  }
}
