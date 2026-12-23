import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionContainer } from "../../aws/sim-aws-account-region-scope.js";
import { SimEventBridgeTargetNotFound } from "../error/sim-event-bridge-delivery.error.js";
import { refuseUnadmittedRule } from "./sim-event-bridge-queue-admission.js";
import {
  type SimEventBridgeDeliverySource,
  simEventBridgeServicePrincipal,
} from "./sim-event-bridge-delivery.js";

/**
 * One SQS message attribute, as SendMessage takes it.
 */
export interface SimEventBridgeStringAttribute {
  readonly DataType: string;
  readonly StringValue: string;
}

/**
 * One message EventBridge sends to a queue, and the queue it is for.
 */
export interface SimEventBridgeQueueMessage {
  readonly queueName: string;
  readonly queueArn: string;
  readonly body: string;
  readonly attributes?: Readonly<Record<string, SimEventBridgeStringAttribute>>;
  readonly groupId?: string | undefined;
  readonly source: SimEventBridgeDeliverySource;

  /** The role session to send as, in place of the service principal. */
  readonly caller?: SimAwsCaller | undefined;
}

/**
 * Send a message to a queue as EventBridge, if the queue admits it for the
 * rule.
 *
 * A target queue and a dead-letter queue are reached the same way. Both are
 * sent to as `events.amazonaws.com`, and both need the queue policy to admit
 * that principal for the rule. A target queue can also be sent to as the
 * target's role, and SQS then decides on that role.
 */
export async function sendEventBridgeQueueMessage(
  scope: SimAwsAccountRegionContainer,
  message: SimEventBridgeQueueMessage,
): Promise<void> {
  const { queueArn } = message;
  const queue = scope.sqs().findQueue(message.queueName);

  if (queue === undefined) {
    throw new SimEventBridgeTargetNotFound(
      `${queueArn} is not a simulated SQS queue.`,
    );
  }

  if (message.caller === undefined) {
    refuseUnadmittedRule(scope, queue, message.source);
  }

  // Sent through the ordinary SendMessage path, so a delivered event is the
  // same thing an SDK caller would have sent, and is authorized again on the
  // way in.
  await scope.sqs().sendMessage(
    {
      input: {
        QueueUrl: queue.arn.url,
        MessageBody: message.body,
        MessageAttributes: message.attributes,
        MessageGroupId: message.groupId,
      },
    },
    {
      caller: message.caller ?? {
        kind: "service",
        service: simEventBridgeServicePrincipal,
      },
      ...message.source,
    },
  );
}
