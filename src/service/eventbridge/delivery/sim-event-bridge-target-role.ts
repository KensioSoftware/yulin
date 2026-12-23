import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimAws } from "../../aws/sim-aws.js";
import {
  assumeSimServiceRole,
  type SimServiceRoleRefusals,
} from "../../sts/service-role/sim-service-role.js";
import { simServiceRoleTarget } from "../../sts/service-role/sim-service-role-target.js";
import { SimEventBridgeDeliveryNotPermitted } from "../error/sim-event-bridge-delivery.error.js";
import {
  type SimEventBridgeDeliveryRequest,
  simEventBridgeServicePrincipal,
} from "./sim-event-bridge-delivery.js";

/**
 * The session name AWS gives a role a rule assumes to reach its target.
 */
const sessionName = "AWSEvents";

/**
 * What a rule says when it could not assume its target's role.
 */
const refusals: SimServiceRoleRefusals = {
  missingRole: (target) =>
    new SimEventBridgeDeliveryNotPermitted(
      `${target.roleArn} is not a simulated IAM role, so the rule could not ` +
        `assume it to reach its target.`,
    ),
  untrustedRole: (target, servicePrincipal) =>
    new SimEventBridgeDeliveryNotPermitted(
      `The trust policy of ${target.roleArn} does not allow ` +
        `${servicePrincipal} to assume it, so the rule could not reach its ` +
        `target. Add it to the role's AssumeRolePolicyDocument.`,
    ),
};

/**
 * Assume the role a target names, and answer with the caller it makes.
 *
 * A target with no role makes no caller. A queue, topic or function is then
 * reached as `events.amazonaws.com` and admitted by its own resource policy.
 *
 * The role is assumed in its own Account, which is not necessarily the
 * target's. The rule is the `aws:SourceArn` AWS documents for the trust policy
 * condition it recommends against the confused deputy problem.
 */
export async function assumeEventBridgeTargetRole(
  simAws: SimAws,
  request: SimEventBridgeDeliveryRequest,
): Promise<SimAwsCaller | undefined> {
  const { arn, roleArn } = request.target;

  if (roleArn === undefined) {
    return undefined;
  }

  const target = simServiceRoleTarget(roleArn);

  return await assumeSimServiceRole({
    target,
    servicePrincipal: simEventBridgeServicePrincipal,
    sessionName,
    scope: simAws.accountRegionScope(target.accountId, arn.regionName),
    source: { arn: request.ruleArn, accountId: request.ruleOwnerAccountId },
    refusals,
  });
}
