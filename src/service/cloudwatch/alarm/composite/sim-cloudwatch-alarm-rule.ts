import type { SimCloudWatchAlarmState } from "../sim-cloudwatch-alarm-state.js";

/**
 * Where a rule reads the state of a child alarm from.
 */
export type SimCloudWatchStateOf = (
  alarmName: string,
) => SimCloudWatchAlarmState | undefined;

/**
 * A condition a rule states, as something that reads the states of its
 * children.
 */
export type SimCloudWatchRuleCondition = (
  stateOf: SimCloudWatchStateOf,
) => boolean;

/**
 * A composite alarm's rule.
 */
export interface SimCloudWatchAlarmRule {
  /** The rule as the request wrote it. */
  readonly text: string;

  /** The names of the alarms the rule refers to, each of them once. */
  readonly children: readonly string[];

  /** Whether the rule puts the composite alarm in ALARM. */
  readonly holds: SimCloudWatchRuleCondition;
}
