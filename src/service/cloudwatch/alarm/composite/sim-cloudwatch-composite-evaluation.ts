import type {
  SimCloudWatchAnyAlarm,
  SimCloudWatchAlarmStanding,
  SimCloudWatchCompositeAlarm,
} from "../sim-cloudwatch-alarm.js";
import type { SimCloudWatchAlarmStore } from "../sim-cloudwatch-alarm-store.js";
import {
  simCloudWatchLongTimestamp,
  simCloudWatchTimestamp,
} from "../sim-cloudwatch-alarm-text.js";

/**
 * Where a composite alarm's rule puts it, given the states its children are
 * in.
 *
 * It answers undefined for an alarm that is part of a cycle, because
 * CloudWatch stops evaluating those. The rule is evaluated for its creation
 * or an update where `because` says so, and for a child's change of state
 * otherwise.
 */
export function evaluateSimCloudWatchComposite(
  alarms: SimCloudWatchAlarmStore,
  composite: SimCloudWatchCompositeAlarm,
  because: SimCloudWatchAnyAlarm | "created" | "updated",
  at: Date,
): SimCloudWatchAlarmStanding | undefined {
  if (dependsOnACycle(alarms, composite.name, [])) {
    return undefined;
  }

  const { rule } = composite.definition;
  const state = rule.holds((name) => alarms.findAny(name)?.state)
    ? "ALARM"
    : "OK";
  const isChildChange = typeof because !== "string";
  const triggering = isChildChange
    ? [because]
    : rule.children.flatMap((name) => alarms.findAny(name) ?? []);

  return {
    state,
    reason: isChildChange
      ? `${because.arn} transitioned to ${because.state} at ${simCloudWatchLongTimestamp(
          because.stateUpdatedAt,
        )}`
      : `${composite.arn} was ${because} and its alarm rule evaluates to ${
          state
        }`,
    reasonData: JSON.stringify({
      triggeringAlarms: triggering.map((alarm) => ({
        arn: alarm.arn,
        state: {
          value: alarm.state,
          timestamp: simCloudWatchTimestamp(alarm.stateUpdatedAt),
        },
      })),
    }),
    at,
  };
}

/**
 * Whether following an alarm's children comes back to an alarm already on the
 * path.
 */
function dependsOnACycle(
  alarms: SimCloudWatchAlarmStore,
  alarmName: string,
  path: readonly string[],
): boolean {
  if (path.includes(alarmName)) {
    return true;
  }

  const children =
    alarms.findComposite(alarmName)?.definition.rule.children ?? [];

  return children.some((child) =>
    dependsOnACycle(alarms, child, [...path, alarmName]),
  );
}

/**
 * The composite alarms whose rules refer to an alarm.
 */
export function simCloudWatchCompositeParents(
  alarms: SimCloudWatchAlarmStore,
  alarmName: string,
): readonly SimCloudWatchCompositeAlarm[] {
  return alarms.composites.filter((composite) =>
    composite.definition.rule.children.includes(alarmName),
  );
}
