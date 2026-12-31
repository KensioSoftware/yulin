import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";

/**
 * One authorization question: what is being done, to what, by whom, and
 * the condition values that go with it.
 */
export interface SimCloudWatchAuthorization {
  readonly action: string;
  readonly resource: string;
  readonly caller: SimAwsCaller | undefined;
  readonly conditions?: SimIamConditions | undefined;
}

/**
 * Put one CloudWatch request to simulated IAM, refusing it if the answer is no.
 */
export function decideSimCloudWatchRequest(
  iam: SimIamInterServiceAuthZ,
  request: SimCloudWatchAuthorization,
): SimAwsResolvedCaller {
  const { action, resource } = request;
  const decision = iam.authorize({
    action,
    resource,
    caller: request.caller,
    conditionContext: request.conditions,
  });

  if (decision.isDenied) {
    throw new SimIamAccessDenied({
      principal: decision.caller.principal,
      reason: decision.denialReason,
      action,
      resource,
    });
  }

  return decision.caller;
}
