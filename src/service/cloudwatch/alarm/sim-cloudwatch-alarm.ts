import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimCloudWatchInvalidParameterValueException } from "../error/sim-cloudwatch.error.js";
import { SimAwsResourceTags } from "../../aws/tag/sim-aws-resource-tags.js";
import { simCloudWatchAlarmArn } from "./sim-cloudwatch-alarm-arn.js";
import type {
  SimCloudWatchAlarmDefinition,
  SimCloudWatchAlarmSettings,
  SimCloudWatchCompositeAlarmDefinition,
} from "./sim-cloudwatch-alarm-definition.js";
import { SimCloudWatchAlarmHistory } from "./sim-cloudwatch-alarm-history.js";
import type { SimCloudWatchAlarmState } from "./sim-cloudwatch-alarm-state.js";

const maximumTags = 50;

const invalidTag = (message: string): Error =>
  new SimCloudWatchInvalidParameterValueException(message);

interface SimCloudWatchAlarmProperties<
  Definition extends SimCloudWatchAlarmSettings,
> {
  readonly definition: Definition;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly createdAt: Date;
}

/**
 * A state an alarm is in, why, and since when.
 */
export interface SimCloudWatchAlarmStanding {
  readonly state: SimCloudWatchAlarmState;
  readonly reason: string;

  /** The reason as JSON, where there is one. */
  readonly reasonData?: string | undefined;
  readonly at: Date;
}

/**
 * What one state change did to an alarm.
 */
export interface SimCloudWatchAlarmTransition extends SimCloudWatchAlarmStanding {
  readonly previousState: SimCloudWatchAlarmState;
  readonly previous: SimCloudWatchAlarmStanding;
}

/**
 * One alarm in a simulated CloudWatch scope: what it watches, where it stands,
 * and how it got there.
 *
 * A new alarm is in INSUFFICIENT_DATA, as it is on real CloudWatch, because it
 * has not evaluated a period yet. That is a real state and not a placeholder,
 * so it is recorded as the state the first transition came from.
 */
export class SimCloudWatchAlarm<
  Definition extends SimCloudWatchAlarmSettings = SimCloudWatchAlarmDefinition,
> {
  readonly arn: string;
  readonly history = new SimCloudWatchAlarmHistory();
  readonly tags = new SimAwsResourceTags({
    greatest: maximumTags,
    invalid: invalidTag,
    tooMany: invalidTag,
  });

  #definition: Definition;
  #standing: SimCloudWatchAlarmStanding;
  #configurationUpdatedAt: Date;

  constructor(properties: SimCloudWatchAlarmProperties<Definition>) {
    this.#definition = properties.definition;
    this.#standing = {
      state: "INSUFFICIENT_DATA",
      reason: "Unchecked: Initial alarm creation",
      at: properties.createdAt,
    };
    this.#configurationUpdatedAt = properties.createdAt;
    this.arn = simCloudWatchAlarmArn(
      properties.accountRegionScope,
      properties.definition.alarmName,
    );
  }

  get definition(): Definition {
    return this.#definition;
  }

  get name(): string {
    return this.#definition.alarmName;
  }

  get state(): SimCloudWatchAlarmState {
    return this.#standing.state;
  }

  get stateReason(): string {
    return this.#standing.reason;
  }

  get stateReasonData(): string | undefined {
    return this.#standing.reasonData;
  }

  get stateUpdatedAt(): Date {
    return this.#standing.at;
  }

  get configurationUpdatedAt(): Date {
    return this.#configurationUpdatedAt;
  }

  /**
   * Take a new configuration, keeping the state and history.
   *
   * Real PutMetricAlarm on an existing name updates the alarm rather than
   * replacing it, and an alarm that was in ALARM stays there until it next
   * evaluates.
   */
  redefine(definition: Definition, at: Date): void {
    this.#definition = definition;
    this.#configurationUpdatedAt = at;
  }

  /**
   * Turn this alarm's actions on or off.
   */
  switchActions(actionsEnabled: boolean, at: Date): void {
    this.redefine({ ...this.#definition, actionsEnabled }, at);
  }

  /**
   * Move to a state, recording the transition, or do nothing if it is already
   * there.
   *
   * Announcing the change is the caller's job.
   */
  moveTo(
    standing: SimCloudWatchAlarmStanding,
  ): SimCloudWatchAlarmTransition | undefined {
    const previous = this.#standing;

    if (standing.state === previous.state) {
      return undefined;
    }

    const transition = {
      ...standing,
      previousState: previous.state,
      previous,
    };

    this.#standing = standing;
    this.history.record({
      timestamp: standing.at,
      previousState: previous.state,
      state: standing.state,
      reason: standing.reason,
      transition,
    });

    return transition;
  }
}

/**
 * An alarm whose state comes from the states of other alarms.
 */
export type SimCloudWatchCompositeAlarm =
  SimCloudWatchAlarm<SimCloudWatchCompositeAlarmDefinition>;

/**
 * An alarm of either type.
 */
export type SimCloudWatchAnyAlarm =
  | SimCloudWatchAlarm
  | SimCloudWatchCompositeAlarm;

/**
 * Whether an alarm watches metrics.
 */
export function isSimCloudWatchMetricAlarm(
  alarm: SimCloudWatchAnyAlarm,
): alarm is SimCloudWatchAlarm {
  return alarm.definition.type === "MetricAlarm";
}

/**
 * Whether an alarm watches other alarms.
 */
export function isSimCloudWatchCompositeAlarm(
  alarm: SimCloudWatchAnyAlarm,
): alarm is SimCloudWatchCompositeAlarm {
  return alarm.definition.type === "CompositeAlarm";
}
