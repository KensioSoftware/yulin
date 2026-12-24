import { SimEventTargetArn } from "./sim-event-target-arn.js";
import {
  SimEventTargetDeadLetterConfig,
  type SimEventTargetDeadLetterConfigInput,
} from "./sim-event-target-dead-letter-config.js";
import {
  SimEventTargetRetryPolicy,
  type SimEventTargetRetryPolicyInput,
} from "./sim-event-target-retry-policy.js";
import { refuseUnrunnableTask } from "./sim-event-target-ecs.js";
import {
  simEventTargetInput,
  type SimEventTargetInput,
  type SimEventTargetInputProperties,
} from "./input/sim-event-target-input.js";
import { simEventTargetId } from "./sim-event-target-id.js";
import { refuseBusInput } from "./sim-event-target-bus-input.js";
import { refuseUnusableLogInput } from "./sim-event-target-log-input.js";
import {
  refuseMisplacedParameters,
  type SimEventTargetParametersProperties,
} from "./sim-event-target-parameters.js";
import { simEventTargetRoleArn } from "./sim-event-target-role-arn.js";

/**
 * One target as a request carries it.
 */
export interface SimEventTargetType
  extends SimEventTargetInputProperties, SimEventTargetParametersProperties {
  readonly Id?: string | undefined;
  readonly Arn?: string | undefined;
  readonly RoleArn?: string | undefined;
  readonly RetryPolicy?: SimEventTargetRetryPolicyInput | undefined;
  readonly DeadLetterConfig?: SimEventTargetDeadLetterConfigInput | undefined;
}

/**
 * One place a rule sends the events it matches.
 *
 * A target's id is how it is replaced and removed, and it is unique within one
 * rule rather than globally. Two rules may each have a target called `main`,
 * and one rule may send the same event to two targets with different ids and
 * the same ARN.
 */
export class SimEventTarget {
  public readonly id: string;
  public readonly arn: SimEventTargetArn;

  /**
   * The target as the request wrote it, for reporting it back.
   */
  public readonly declared: SimEventTargetType;

  /**
   * How the text this target receives is built for one event.
   */
  public readonly input: SimEventTargetInput;

  /**
   * The role the rule reaches this target as, where it has one.
   */
  public readonly roleArn: string | undefined;

  /**
   * How long and how often a failed delivery is retried, where the target
   * says.
   *
   * A target without one is delivered once. Real EventBridge retries such a
   * target for up to 24 hours by default, and that divergence is documented.
   */
  public readonly retryPolicy: SimEventTargetRetryPolicy | undefined;

  /**
   * The queue an event goes to once delivery is given up, where the target
   * names one.
   */
  public readonly deadLetterConfig: SimEventTargetDeadLetterConfig | undefined;

  private constructor(declared: SimEventTargetType, arn: SimEventTargetArn) {
    this.id = simEventTargetId(declared.Id);
    this.arn = arn;
    this.declared = declared;
    this.input = simEventTargetInput(declared);
    this.roleArn = simEventTargetRoleArn(arn, declared.RoleArn);
    this.retryPolicy = SimEventTargetRetryPolicy.optional(declared.RetryPolicy);
    this.deadLetterConfig = SimEventTargetDeadLetterConfig.optional(
      declared.DeadLetterConfig,
    );
  }

  /**
   * Read a target from request input.
   *
   * A copy is kept, since the caller owns what it passed in and the target is
   * read again on every delivery.
   */
  static of(target: SimEventTargetType): SimEventTarget {
    const arn = SimEventTargetArn.of(target.Arn);

    refuseMisplacedParameters(arn, target);
    refuseUnusableLogInput(arn, target);
    refuseBusInput(arn, target);
    refuseUnrunnableTask(arn, target);

    return new this(structuredClone(target), arn);
  }
}
