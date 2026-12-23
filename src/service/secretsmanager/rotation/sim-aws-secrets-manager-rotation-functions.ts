import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAws } from "../../aws/sim-aws.js";
import { simScopeIamAuthZ } from "../../iam/authorize/sim-iam-region-auth-z.js";
import { SimLambdaServiceInvokeAuthorizer } from "../../lambda/command/authorize/sim-lambda-service-invoke-authorizer.js";
import { parseSimLambdaFunctionArn } from "../../lambda/function/sim-lambda-function-arn-parts.js";
import {
  simLambdaInvokeTarget,
  type SimLambdaFunctionTarget,
} from "../../lambda/function/version/sim-lambda-function-target.js";
import type {
  SimSecretsManagerRotationEvent,
  SimSecretsManagerRotationFunctionRequest,
  SimSecretsManagerRotationFunctions,
} from "./sim-secrets-manager-rotation-functions.js";

/**
 * The service principal Secrets Manager invokes a rotation function as.
 */
const servicePrincipal = "secretsmanager.amazonaws.com";

/**
 * The simulated Lambda functions of one simulated AWS instance, as rotation
 * functions.
 *
 * A function is looked up each time it is needed. Its ARN can name any Account
 * and Region in the simulation.
 */
export class SimAwsSecretsManagerRotationFunctions implements SimSecretsManagerRotationFunctions {
  private readonly simAws: SimAws;

  constructor(simAws: SimAws) {
    this.simAws = simAws;
  }

  /**
   * Whether the simulation holds a function with this ARN.
   */
  has(functionArn: string): boolean {
    return this.target(functionArn) !== undefined;
  }

  /**
   * Whether the function's resource policy lets Secrets Manager invoke it for
   * the secret.
   */
  allows(request: SimSecretsManagerRotationFunctionRequest): boolean {
    const target = this.target(request.functionArn);

    if (target === undefined) {
      return false;
    }

    const { accountId, regionName } = target.simFunction.accountRegionScope;
    const iam = simScopeIamAuthZ(
      this.simAws.accountRegionScope(accountId, regionName),
    );

    return !new SimLambdaServiceInvokeAuthorizer({ iam }).authorize({
      resource: target.resource,
      servicePrincipal,
      sourceArn: request.secretArn,
      sourceAccount: request.accountId,
    }).isDenied;
  }

  /**
   * Invoke the function for one step of a rotation.
   */
  async invoke(
    functionArn: string,
    event: SimSecretsManagerRotationEvent,
  ): Promise<void> {
    const target = this.target(functionArn);
    assertDefined(target, `simulated rotation function ${functionArn}`);

    await simLambdaInvokeTarget(target, event);
  }

  private target(functionArn: string): SimLambdaFunctionTarget | undefined {
    const arn = parseSimLambdaFunctionArn(functionArn);

    if (arn === undefined) {
      return undefined;
    }

    return this.simAws
      .accountRegionScope(arn.accountId, arn.regionName)
      .lambda()
      .getSimFunctionTarget(arn.functionName, arn.qualifier);
  }
}
