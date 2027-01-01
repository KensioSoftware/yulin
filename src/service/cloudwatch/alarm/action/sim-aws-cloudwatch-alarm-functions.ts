import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simScopeIamAuthZ } from "../../../iam/authorize/sim-iam-region-auth-z.js";
import { SimLambdaServiceInvokeAuthorizer } from "../../../lambda/command/authorize/sim-lambda-service-invoke-authorizer.js";
import {
  simLambdaSourceAccountConditionKey,
  simLambdaSourceArnConditionKey,
} from "../../../lambda/function/policy/sim-lambda-permission.js";
import { parseSimLambdaFunctionArn } from "../../../lambda/function/sim-lambda-function-arn-parts.js";
import type { SimCloudWatchAlarmNotification } from "./sim-cloudwatch-alarm-targets.js";

const servicePrincipal = "lambda.alarms.cloudwatch.amazonaws.com";

interface SimAwsCloudWatchAlarmFunctionsProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The simulated Lambda functions an alarm's actions invoke.
 *
 * A function may be in another account. Its resource policy has to admit
 * CloudWatch alarms either way.
 */
export class SimAwsCloudWatchAlarmFunctions {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimAwsCloudWatchAlarmFunctionsProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Invoke the function, version or alias an action names.
   *
   * CloudWatch invokes it asynchronously. Lambda owns everything after it takes
   * the event, including handler errors, retries and destinations.
   */
  async invoke(notification: SimCloudWatchAlarmNotification): Promise<void> {
    const { actionArn, alarmArn, event } = notification;
    const arn = parseSimLambdaFunctionArn(actionArn);

    assertDefined(arn, `Lambda function named by alarm action ${actionArn}`);

    const { accountId, regionName, functionName, qualifier } = arn;
    const scope = this.#simAws.accountRegionScope(accountId, regionName);
    const target = scope.lambda().getSimFunctionTarget(functionName, qualifier);

    assertDefined(target, `simulated Lambda function ${actionArn}`);

    const decision = new SimLambdaServiceInvokeAuthorizer({
      iam: simScopeIamAuthZ(scope),
    }).authorize({
      resource: target.resource,
      servicePrincipal,
      sourceArn: alarmArn,
      sourceAccount: this.#accountRegionScope.accountId,
    });

    if (decision.isDenied) {
      throw new Error(
        `The resource policy of ${actionArn} does not allow ` +
          `${servicePrincipal} to invoke it for ${alarmArn}. Grant it with ` +
          `AddPermission.`,
      );
    }

    // Invoke authorizes its caller too. CloudWatch is named again, because a
    // service control policy limits every principal of the Account and no
    // service.
    await scope.lambda().invoke(
      {
        input: {
          FunctionName: actionArn,
          InvocationType: "Event",
          Payload: JSON.stringify(event),
        },
      },
      {
        caller: { kind: "service", service: servicePrincipal },
        requestConditions: {
          [simLambdaSourceArnConditionKey]: alarmArn,
          [simLambdaSourceAccountConditionKey]:
            this.#accountRegionScope.accountId,
        },
      },
    );
  }
}
