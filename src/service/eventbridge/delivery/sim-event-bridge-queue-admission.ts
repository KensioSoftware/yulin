import type { SimAwsAccountRegionContainer } from "../../aws/sim-aws-account-region-scope.js";
import { simScopeIamAuthZ } from "../../iam/authorize/sim-iam-region-auth-z.js";
import { SimSqsServiceSendAuthorizer } from "../../sqs/command/authorize/sim-sqs-service-send-authorizer.js";
import type { SimSqsQueue } from "../../sqs/queue/sim-sqs-queue.js";
import { SimEventBridgeDeliveryNotPermitted } from "../error/sim-event-bridge-delivery.error.js";
import {
  type SimEventBridgeDeliverySource,
  simEventBridgeServicePrincipal,
} from "./sim-event-bridge-delivery.js";

/**
 * Refuse a queue whose policy does not admit EventBridge for the rule.
 */
export function refuseUnadmittedRule(
  scope: SimAwsAccountRegionContainer,
  queue: SimSqsQueue,
  source: SimEventBridgeDeliverySource,
): void {
  const decision = new SimSqsServiceSendAuthorizer({
    iam: simScopeIamAuthZ(scope),
  }).authorize({
    queue,
    servicePrincipal: simEventBridgeServicePrincipal,
    ...source,
  });

  if (decision.isDenied) {
    throw new SimEventBridgeDeliveryNotPermitted(
      `The queue policy of ${queue.arn.value} does not allow ` +
        `${simEventBridgeServicePrincipal} to send to it for ` +
        `${source.sourceArn}. Grant sqs:SendMessage with the queue's ` +
        `Policy attribute.`,
    );
  }
}
