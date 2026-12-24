import type { SimSqsQueueAttributeInput } from "./sim-sqs-queue-attributes.js";
import {
  simSqsQueuePolicyAttributeName,
  simSqsRedriveAllowPolicyAttributeName,
  simSqsRedrivePolicyAttributeName,
} from "./sim-sqs-queue-attribute-specs.js";
import { SimSqsQueueJsonAttribute } from "./sim-sqs-queue-json-attribute.js";
import { SimSqsQueuePolicy } from "./sim-sqs-queue-policy.js";
import { SimSqsRedriveAllowPolicy } from "./sim-sqs-redrive-allow-policy.js";
import { SimSqsRedrivePolicy } from "./sim-sqs-redrive-policy.js";

interface SimSqsQueueJsonAttributesProperties {
  readonly redrive: SimSqsQueueJsonAttribute<SimSqsRedrivePolicy>;
  readonly redriveAllow: SimSqsQueueJsonAttribute<SimSqsRedriveAllowPolicy>;
  readonly policy: SimSqsQueueJsonAttribute<SimSqsQueuePolicy>;
}

/**
 * The JSON documents one queue holds: its redrive policy, its redrive allow
 * policy and its own policy.
 *
 * They are kept together and apart from the numeric attributes because they
 * behave the same way as each other and differently from an amount. Each is
 * absent until it is set, parsed and validated when it is set, and reported
 * back as the string it was set with.
 */
export class SimSqsQueueJsonAttributes {
  private readonly redrive: SimSqsQueueJsonAttribute<SimSqsRedrivePolicy>;
  private readonly redriveAllow: SimSqsQueueJsonAttribute<SimSqsRedriveAllowPolicy>;
  private readonly policy: SimSqsQueueJsonAttribute<SimSqsQueuePolicy>;

  private constructor(properties: SimSqsQueueJsonAttributesProperties) {
    this.redrive = properties.redrive;
    this.redriveAllow = properties.redriveAllow;
    this.policy = properties.policy;
  }

  /**
   * The documents a queue created with no attributes holds, which is none
   * of them.
   */
  static defaults(): SimSqsQueueJsonAttributes {
    return new this({
      redrive: new SimSqsQueueJsonAttribute({
        name: simSqsRedrivePolicyAttributeName,
        parse: (value) => SimSqsRedrivePolicy.parse(value),
        held: undefined,
      }),
      redriveAllow: new SimSqsQueueJsonAttribute({
        name: simSqsRedriveAllowPolicyAttributeName,
        parse: (value) => SimSqsRedriveAllowPolicy.parse(value),
        held: undefined,
      }),
      policy: new SimSqsQueueJsonAttribute({
        name: simSqsQueuePolicyAttributeName,
        parse: (value) => SimSqsQueuePolicy.parse(value),
        held: undefined,
      }),
    });
  }

  /** Where failed messages go, and after how many receives, if anywhere. */
  get redrivePolicy(): SimSqsRedrivePolicy | undefined {
    return this.redrive.document;
  }

  /** Which queues may redrive to this one, if it says. */
  get redriveAllowPolicy(): SimSqsRedriveAllowPolicy | undefined {
    return this.redriveAllow.document;
  }

  /** Who the queue itself admits, if anyone. */
  get queuePolicy(): SimSqsQueuePolicy | undefined {
    return this.policy.document;
  }

  /**
   * These attributes after a request, holding what it sets and keeping what it
   * does not mention.
   */
  with(requested: SimSqsQueueAttributeInput): SimSqsQueueJsonAttributes {
    return new SimSqsQueueJsonAttributes({
      redrive: this.redrive.with(requested),
      redriveAllow: this.redriveAllow.with(requested),
      policy: this.policy.with(requested),
    });
  }

  /**
   * Whether every document a request names is the one already held.
   */
  matches(requested: SimSqsQueueAttributeInput): boolean {
    return this.held.every((attribute) => attribute.matches(requested));
  }

  /**
   * Add these attributes to what SQS reports about the queue, leaving out
   * whichever of them the queue has no value for.
   */
  reportInto(reported: Map<string, string>): void {
    for (const attribute of this.held) {
      attribute.reportInto(reported);
    }
  }

  private get held(): readonly Pick<
    SimSqsQueueJsonAttribute<never>,
    "matches" | "reportInto"
  >[] {
    return [this.redrive, this.redriveAllow, this.policy];
  }
}
