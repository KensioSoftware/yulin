import { isRecord } from "../../../util/type-guard/record.js";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";
import { parseSnsTopicArn } from "../topic/sim-sns-topic-arn.js";
import { isSimSnsFifoName } from "../topic/sim-sns-topic-name.js";
import { SimSnsQueueEndpointArn } from "./sim-sns-queue-endpoint-arn.js";
import { simSnsRedrivePolicyAttributeName } from "./sim-sns-subscription-attribute-names.js";

/**
 * The subscription a redrive policy is set on.
 */
interface SimSnsRedrivenSubscription {
  readonly topicArn: string;
  readonly owner: string;
}

/**
 * Where a subscription sends a message its endpoint would not take.
 */
export class SimSnsRedrivePolicy {
  public readonly value: string;
  public readonly target: SimSnsQueueEndpointArn;

  private constructor(value: string, target: SimSnsQueueEndpointArn) {
    this.value = value;
    this.target = target;
  }

  /**
   * Read a `RedrivePolicy` attribute value, refusing one that names no queue.
   */
  static parse(value: string): SimSnsRedrivePolicy {
    return new this(
      value,
      SimSnsQueueEndpointArn.parse(targetArnIn(value), "RedrivePolicy"),
    );
  }

  /**
   * Add this policy to what SNS reports about the subscription.
   */
  reportInto(reported: Map<string, string>): void {
    reported.set(simSnsRedrivePolicyAttributeName, this.value);
  }

  /**
   * Refuse a dead-letter queue the subscription cannot use.
   *
   * AWS requires the queue to be in the subscription's own Account and Region,
   * and to be a FIFO queue exactly when the topic is a FIFO topic.
   */
  assertServes(subscription: SimSnsRedrivenSubscription): void {
    const { accountId, regionName, value } = this.target;
    const { topicArn, owner } = subscription;

    if (
      accountId !== owner ||
      regionName !== parseSnsTopicArn(topicArn)?.regionName
    ) {
      throw invalid(
        `${value} must be in the same Account and Region as the subscription`,
      );
    }

    if (isSimSnsFifoName(value) !== isSimSnsFifoName(topicArn)) {
      throw invalid(
        `${value} must be a FIFO queue for a FIFO topic, and a standard ` +
          `queue for a standard topic`,
      );
    }
  }
}

function targetArnIn(value: string): string {
  const { deadLetterTargetArn: targetArn } = parsed(value);

  if (typeof targetArn !== "string") {
    throw invalid(`deadLetterTargetArn is required and must be a queue ARN`);
  }

  return targetArn;
}

function parsed(value: string): Record<string, unknown> {
  let document: unknown;

  try {
    document = JSON.parse(value);
  } catch {
    throw invalid("failed to parse JSON");
  }

  if (!isRecord(document)) {
    throw invalid("must be a JSON object");
  }

  return document;
}

function invalid(reason: string): Error {
  return new SimSnsInvalidParameterException(
    `Invalid parameter: RedrivePolicy: ${reason}`,
  );
}
