import { SimLambdaServiceInvokeAuthorizer } from "../../lambda/command/authorize/sim-lambda-service-invoke-authorizer.js";
import {
  SimEventBridgeDeliveryNotPermitted,
  SimEventBridgeTargetNotFound,
} from "../error/sim-event-bridge-delivery.error.js";
import {
  type SimEventBridgeAssumedDelivery,
  simEventBridgeDeliverySource,
  simEventBridgeServicePrincipal,
} from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryDocument } from "./sim-event-bridge-delivery-input.js";
import { simScopeIamAuthZ } from "../../iam/authorize/sim-iam-region-auth-z.js";
import { simLambdaResourcePolicies } from "../../lambda/command/authorize/sim-lambda-resource-policies.js";
import type { SimLambdaPolicyResource } from "../../lambda/function/policy/sim-lambda-policy-resource.js";

const invokeAction = "lambda:InvokeFunction";

/**
 * Invoke the function a target names, if the function admits EventBridge for
 * this rule or the target's role may invoke it.
 *
 * Everything is asked of the function's own Account, which is what makes a
 * function in another Account reachable. The function, the version or alias a
 * qualified target named, and the resource policy are all resolved on every
 * delivery. A permission taken away afterwards stops delivery, and an alias
 * moved to another version moves what runs.
 */
export async function deliverToFunction(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope } = delivery;
  const targetArn = request.target.arn;
  const target = scope
    .lambda()
    .getSimFunctionTarget(targetArn.resourceName, targetArn.functionQualifier);

  if (target === undefined) {
    throw new SimEventBridgeTargetNotFound(
      targetArn.functionQualifier === undefined
        ? `${targetArn.value} is not a simulated Lambda function.`
        : `${targetArn.value} names no simulated Lambda function version ` +
            "or alias.",
    );
  }

  refuseUnadmittedInvoke(delivery, target.resource);

  // Invoked directly rather than through an Invoke command, because the
  // rule is already inside the background task that stands for the
  // asynchronous invocation real EventBridge makes, and because a handler
  // failure has to reach the delivery outcome rather than being swallowed
  // as an asynchronous invocation error.
  await target.simFunction.invoke(
    simEventBridgeDeliveryDocument(request),
    target.resource.arn,
  );
}

/**
 * Refuse an invocation neither the function's policy nor the target's role
 * allows.
 */
function refuseUnadmittedInvoke(
  { request, scope, caller }: SimEventBridgeAssumedDelivery,
  resource: SimLambdaPolicyResource,
): void {
  const { arn, roleArn } = request.target;

  if (caller === undefined) {
    const source = simEventBridgeDeliverySource(request);
    const decision = new SimLambdaServiceInvokeAuthorizer({
      iam: simScopeIamAuthZ(scope),
    }).authorize({
      resource,
      servicePrincipal: simEventBridgeServicePrincipal,
      ...source,
    });

    if (decision.isDenied) {
      throw new SimEventBridgeDeliveryNotPermitted(
        `The resource policy of ${arn.value} does not allow ` +
          `${simEventBridgeServicePrincipal} to invoke it for ` +
          `${source.sourceArn}. Grant it with AddPermission.`,
      );
    }

    return;
  }

  const decision = scope
    .lambda()
    .withTagConditions(simScopeIamAuthZ(scope))
    .authorize({
      action: invokeAction,
      resource: resource.arn,
      caller,
      resourcePolicies: simLambdaResourcePolicies(resource),
    });

  if (decision.isDenied) {
    throw new SimEventBridgeDeliveryNotPermitted(
      `${String(roleArn)} is not allowed to ${invokeAction} on ` +
        `${arn.value}. Grant it in a policy on the target's role.`,
    );
  }
}
