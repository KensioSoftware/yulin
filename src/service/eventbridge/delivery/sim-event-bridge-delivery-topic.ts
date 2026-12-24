import { SimSnsServicePublishAuthorizer } from "../../sns/command/authorize/sim-sns-service-publish-authorizer.js";
import {
  SimEventBridgeDeliveryNotPermitted,
  SimEventBridgeTargetNotFound,
} from "../error/sim-event-bridge-delivery.error.js";
import {
  type SimEventBridgeAssumedDelivery,
  simEventBridgeDeliverySource,
  simEventBridgeServicePrincipal,
} from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryText } from "./sim-event-bridge-delivery-input.js";
import { callAsEventBridgeTargetRole } from "./sim-event-bridge-role-call.js";
import type { SimSnsTopic } from "../../sns/topic/sim-sns-topic.js";
import { simScopeIamAuthZ } from "../../iam/authorize/sim-iam-region-auth-z.js";

/**
 * Publish the event to the topic a target names, if the topic admits
 * EventBridge for this rule or the target's role may publish to it.
 *
 * The published message is the event as JSON, which the topic then fans out to
 * its own subscriptions. Each subscriber sees the event inside SNS's own
 * envelope.
 */
export async function deliverToTopic(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;
  const targetArn = request.target.arn;
  const topic = scope.sns().findTopic(targetArn.resource);

  if (topic === undefined) {
    throw new SimEventBridgeTargetNotFound(
      `${targetArn.value} is not a simulated SNS topic.`,
    );
  }

  if (caller === undefined) {
    refuseUnadmittedRule(delivery, topic);
  }

  // Published through the ordinary Publish path, so a delivered event fans
  // out to the topic's subscriptions exactly as an SDK caller's message
  // would.
  await callAsEventBridgeTargetRole(delivery, () =>
    scope.sns().publish(
      {
        input: {
          TopicArn: topic.arn.value,
          Message: simEventBridgeDeliveryText(request),
        },
      },
      {
        caller: caller ?? {
          kind: "service",
          service: simEventBridgeServicePrincipal,
        },
        ...simEventBridgeDeliverySource(request),
      },
    ),
  );
}

/**
 * Refuse a topic whose policy does not admit EventBridge for the rule.
 */
function refuseUnadmittedRule(
  { request, scope }: SimEventBridgeAssumedDelivery,
  topic: SimSnsTopic,
): void {
  const source = simEventBridgeDeliverySource(request);
  const decision = new SimSnsServicePublishAuthorizer({
    iam: simScopeIamAuthZ(scope),
  }).authorize({
    topic,
    servicePrincipal: simEventBridgeServicePrincipal,
    ...source,
  });

  if (decision.isDenied) {
    throw new SimEventBridgeDeliveryNotPermitted(
      `The topic policy of ${topic.arn.value} does not allow ` +
        `${simEventBridgeServicePrincipal} to publish to it for ` +
        `${source.sourceArn}. Grant sns:Publish with the topic's Policy ` +
        `attribute.`,
    );
  }
}
