import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionContainer } from "../../aws/sim-aws-account-region-scope.js";
import type { SimEventBridgeEvent } from "../event/sim-event-bridge-event.js";
import type { SimEventTarget } from "../target/sim-event-target.js";

/**
 * The service principal simulated EventBridge reaches another service as.
 *
 * This is the principal a target's resource policy has to admit, which is why
 * a queue targeted by a rule needs `events.amazonaws.com` in its policy and a
 * function needs it in an `AddPermission` grant.
 */
export const simEventBridgeServicePrincipal = "events.amazonaws.com";

/**
 * One event on its way from a rule to one of its targets.
 *
 * The rule comes along because the target's policy is nearly always
 * conditioned on it: a queue admits `events.amazonaws.com` for one rule ARN
 * rather than for EventBridge at large, which is what `aws:SourceArn` carries.
 */
export interface SimEventBridgeDeliveryRequest {
  readonly target: SimEventTarget;
  readonly event: SimEventBridgeEvent;
  readonly ruleArn: string;
  readonly ruleName: string;
  readonly ruleOwnerAccountId: string;

  /** When the event reached the bus. */
  readonly receivedAt: Date;
}

/**
 * One delivery, once the rule has whatever role its target names.
 */
export interface SimEventBridgeAssumedDelivery {
  readonly request: SimEventBridgeDeliveryRequest;

  /** The Account and Region the target ARN names. */
  readonly scope: SimAwsAccountRegionContainer;

  /**
   * The role session the rule reaches the target as. A target with no role is
   * reached as the EventBridge service principal.
   */
  readonly caller: SimAwsCaller | undefined;
}

/**
 * Somewhere a simulated rule can send an event.
 *
 * There is one implementation per target service, because what a target is
 * asked and what it is handed differ by service: a queue receives a message
 * body, a topic receives a published message, and a function receives an
 * invocation payload.
 */
export interface SimEventBridgeDeliveryTargets {
  /**
   * Send one event to a target, refusing if the target does not admit
   * EventBridge.
   */
  deliver(request: SimEventBridgeDeliveryRequest): Promise<void>;

  /**
   * Send an event EventBridge gave up delivering to its target's dead-letter
   * queue, refusing if the queue does not admit EventBridge.
   */
  deadLetter(request: SimEventBridgeDeadLetterRequest): Promise<void>;
}

/**
 * Which of a target's retry limits ran out, as the dead-letter message's
 * `EXHAUSTED_RETRY_CONDITION` names it.
 */
export type SimEventBridgeExhaustedRetryCondition =
  | "MaximumEventAgeInSeconds"
  | "MaximumRetryAttempts";

/**
 * One event on its way to a target's dead-letter queue, and why.
 *
 * A failure EventBridge does not retry, such as a target that is missing or
 * refuses EventBridge, carries no exhausted condition.
 */
export interface SimEventBridgeDeadLetterRequest {
  readonly delivery: SimEventBridgeDeliveryRequest;
  readonly error: unknown;
  readonly retryAttempts: number;
  readonly exhaustedCondition:
    | SimEventBridgeExhaustedRetryCondition
    | undefined;
}

/**
 * What a target's policy is asked about, as IAM condition values.
 */
export interface SimEventBridgeDeliverySource {
  readonly sourceArn: string;
  readonly sourceAccount: string;
}

/**
 * Which rule a delivery is being made for, and whose it is.
 */
export function simEventBridgeDeliverySource(
  request: SimEventBridgeDeliveryRequest,
): SimEventBridgeDeliverySource {
  return {
    sourceArn: request.ruleArn,
    sourceAccount: request.ruleOwnerAccountId,
  };
}
