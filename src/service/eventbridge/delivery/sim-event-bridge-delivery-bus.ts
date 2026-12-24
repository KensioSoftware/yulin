import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { simServiceRoleConditionContext } from "../../sts/service-role/sim-service-role-source.js";
import { simEventBridgeEventConditions } from "../command/authorize/sim-event-bridge-event-conditions.js";
import {
  SimEventBridgeDeliveryNotPermitted,
  SimEventBridgeTargetNotFound,
} from "../error/sim-event-bridge-delivery.error.js";
import { SimEventBridgeAccessDeniedException } from "../error/sim-event-bridge.error.js";
import type { SimEventBridgeBusEntrance } from "../routing/sim-event-bridge-inbound-events.js";
import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";

/**
 * Put the event on the bus a target names, in that bus's Account and Region.
 *
 * The event keeps its id, and its `account` and `region` stay the sender's. An
 * event goes through one bus to another and no further, since EventBridge
 * sends nothing a rule forwarded on to a third bus.
 */
export function deliverToBus(delivery: SimEventBridgeAssumedDelivery): void {
  const { request, scope } = delivery;
  const { arn } = request.target;

  if (request.event.isForwarded) {
    throw new SimEventBridgeDeliveryNotPermitted(
      `Event ${request.event.id} already came from another event bus, and ` +
        `EventBridge does not forward it to a third, ${arn.value}.`,
    );
  }

  if (!scope.eventBridge().inboundEvents.hasBus(arn.resourceName)) {
    throw new SimEventBridgeTargetNotFound(
      `${arn.value} is not a simulated event bus.`,
    );
  }

  entranceTo(delivery)(request.event.forwarded());
}

/**
 * Ask the target bus to admit the rule.
 *
 * A rule with a role is admitted as that role. A rule without one is admitted
 * as its own Account, which is who a bus policy grants to. The policy can hold
 * either to one rule with `aws:SourceArn`.
 */
function entranceTo({
  request,
  scope,
  caller,
}: SimEventBridgeAssumedDelivery): SimEventBridgeBusEntrance {
  const { arn } = request.target;
  const ruleAccount: SimAwsCaller = {
    kind: "arn",
    arn: `arn:aws:iam::${request.ruleOwnerAccountId}:root`,
  };

  try {
    return scope.eventBridge().inboundEvents.admit(arn.resourceName, {
      caller: caller ?? ruleAccount,
      requestConditions: {
        ...simEventBridgeEventConditions(request.event),
        ...simServiceRoleConditionContext({
          arn: request.ruleArn,
          accountId: request.ruleOwnerAccountId,
        }),
      },
    });
  } catch (error) {
    if (error instanceof SimEventBridgeAccessDeniedException) {
      throw new SimEventBridgeDeliveryNotPermitted(
        `${error.message}. Grant it in the bus policy with PutPermission, ` +
          `and in a policy on the target's role where it has one.`,
      );
    }

    throw error;
  }
}
