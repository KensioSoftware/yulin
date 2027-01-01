import { simCloudWatchCompositeParents } from "../../alarm/composite/sim-cloudwatch-composite-evaluation.js";
import type { SimCloudWatchAnyAlarm } from "../../alarm/sim-cloudwatch-alarm.js";
import type { SimCloudWatchAlarmStore } from "../../alarm/sim-cloudwatch-alarm-store.js";
import {
  SimCloudWatchInvalidParameterCombinationException,
  SimCloudWatchResourceNotFound,
} from "../../error/sim-cloudwatch.error.js";
import type { SimDescribeAlarmsCommandInput } from "./alarm.command.js";
import type { SimCloudWatchRelatedAlarmDetail } from "./alarm-detail.type.js";

/**
 * The alarms related to another, and what to report about each.
 */
export interface SimCloudWatchRelatedAlarms {
  readonly alarms: readonly SimCloudWatchAnyAlarm[];
  readonly detail: (
    alarm: SimCloudWatchAnyAlarm,
  ) => SimCloudWatchRelatedAlarmDetail;
}

/**
 * The children or parents a DescribeAlarms request asks for, or undefined for
 * a request asking for neither.
 *
 * Either parameter goes with paging and nothing else.
 */
export function relatedSimCloudWatchAlarms(
  store: SimCloudWatchAlarmStore,
  input: SimDescribeAlarmsCommandInput,
): SimCloudWatchRelatedAlarms | undefined {
  const {
    ChildrenOfAlarmName: childrenOf,
    ParentsOfAlarmName: parentsOf,
    MaxRecords: _maxRecords,
    NextToken: _nextToken,
    ...others
  } = input;
  const alarmName = childrenOf ?? parentsOf;

  if (alarmName === undefined) {
    return undefined;
  }

  if (
    (childrenOf !== undefined && parentsOf !== undefined) ||
    Object.values(others).some((value) => value !== undefined)
  ) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      "ChildrenOfAlarmName and ParentsOfAlarmName are each used on their own, " +
        "with only MaxRecords and NextToken beside them.",
    );
  }

  if (store.findAny(alarmName) === undefined) {
    throw new SimCloudWatchResourceNotFound(
      `The alarm ${alarmName} does not exist in this account and region.`,
    );
  }

  return childrenOf === undefined
    ? {
        alarms: simCloudWatchCompositeParents(store, alarmName),
        detail: identityDetail,
      }
    : {
        alarms: (
          store.findComposite(alarmName)?.definition.rule.children ?? []
        ).flatMap((child) => store.findAny(child) ?? []),
        detail: stateDetail,
      };
}

function identityDetail(
  alarm: SimCloudWatchAnyAlarm,
): SimCloudWatchRelatedAlarmDetail {
  return { AlarmName: alarm.name, AlarmArn: alarm.arn };
}

function stateDetail(
  alarm: SimCloudWatchAnyAlarm,
): SimCloudWatchRelatedAlarmDetail {
  return {
    ...identityDetail(alarm),
    StateValue: alarm.state,
    StateUpdatedTimestamp: alarm.stateUpdatedAt,
  };
}
