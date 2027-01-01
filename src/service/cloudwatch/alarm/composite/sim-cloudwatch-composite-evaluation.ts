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
 * What a composite alarm is evaluated for, where it is not the change of state
 * of one of its children.
 */
export type SimCloudWatchEvaluationCause =
  | "created"
  | "updated"
  | "released from a cycle";

/**
 * Where a composite alarm's rule puts it, given the states its children are
 * in.
 *
 * It answers undefined for an alarm that is part of a cycle, because
 * CloudWatch stops evaluating those.
 */
export function evaluateSimCloudWatchComposite(
  alarms: SimCloudWatchAlarmStore,
  composite: SimCloudWatchCompositeAlarm,
  because: SimCloudWatchAnyAlarm | SimCloudWatchEvaluationCause,
  at: Date,
): SimCloudWatchAlarmStanding | undefined {
  if (isSimCloudWatchAlarmInCycle(alarms, composite.name)) {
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
export function isSimCloudWatchAlarmInCycle(
  alarms: SimCloudWatchAlarmStore,
  alarmName: string,
): boolean {
  const path = new Set<string>();
  const acyclic = new Set<string>();

  const leadsToCycle = (name: string): boolean => {
    if (path.has(name)) {
      return true;
    }

    if (acyclic.has(name)) {
      return false;
    }

    path.add(name);

    if (childrenOf(alarms, name).some((child) => leadsToCycle(child))) {
      return true;
    }

    path.delete(name);
    acyclic.add(name);

    return false;
  };

  return leadsToCycle(alarmName);
}

/**
 * How many composite alarms lie below an alarm that is in no cycle, along its
 * longest path.
 */
export function simCloudWatchCompositeDepth(
  alarms: SimCloudWatchAlarmStore,
  alarmName: string,
): number {
  const depths = new Map<string, number>();

  const depthOf = (name: string): number => {
    const depth =
      depths.get(name) ??
      Math.max(
        0,
        ...childrenOf(alarms, name).map((child) => 1 + depthOf(child)),
      );

    depths.set(name, depth);

    return depth;
  };

  return depthOf(alarmName);
}

function childrenOf(
  alarms: SimCloudWatchAlarmStore,
  alarmName: string,
): readonly string[] {
  return alarms.findComposite(alarmName)?.definition.rule.children ?? [];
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
