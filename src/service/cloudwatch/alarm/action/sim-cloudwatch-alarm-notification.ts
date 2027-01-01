import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  isSimCloudWatchCompositeAlarm,
  type SimCloudWatchAlarmTransition,
  type SimCloudWatchAnyAlarm,
} from "../sim-cloudwatch-alarm.js";
import { simCloudWatchTimestamp } from "../sim-cloudwatch-alarm-text.js";
import { simCloudWatchAlarmTrigger } from "./sim-cloudwatch-alarm-trigger.js";

interface SimCloudWatchAlarmMessageProperties {
  readonly alarm: SimCloudWatchAnyAlarm;
  readonly transition: SimCloudWatchAlarmTransition;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The subject line real CloudWatch puts on an alarm notification.
 */
export function simCloudWatchAlarmSubject(
  properties: SimCloudWatchAlarmMessageProperties,
): string {
  const { transition, accountRegionScope } = properties;
  const name = properties.alarm.name;

  return `${transition.state}: "${name}" in ${accountRegionScope.regionName}`;
}

/**
 * The JSON body real CloudWatch publishes when an alarm changes state.
 *
 * The shape is what a subscriber parses, so it is worth matching: a Lambda
 * function reading `NewStateValue` out of an SNS message is the code a test
 * here is most likely to be exercising.
 *
 * `Region` carries the region code rather than the human name real CloudWatch
 * uses ("eu-west-2" rather than "EU (London)"), because the simulation knows
 * the code and nothing here maps one to the other.
 */
export function simCloudWatchAlarmMessage(
  properties: SimCloudWatchAlarmMessageProperties,
): string {
  const { alarm, transition, accountRegionScope } = properties;
  const definition = alarm.definition;

  return JSON.stringify({
    AlarmName: alarm.name,
    AlarmDescription: definition.alarmDescription ?? null,
    AWSAccountId: accountRegionScope.accountId,
    AlarmConfigurationUpdatedTimestamp: simCloudWatchTimestamp(
      alarm.configurationUpdatedAt,
    ),
    NewStateValue: transition.state,
    NewStateReason: transition.reason,
    StateChangeTime: simCloudWatchTimestamp(transition.at),
    Region: accountRegionScope.regionName,
    AlarmArn: alarm.arn,
    OldStateValue: transition.previousState,
    OKActions: definition.okActions,
    AlarmActions: definition.alarmActions,
    InsufficientDataActions: definition.insufficientDataActions,
    ...(isSimCloudWatchCompositeAlarm(alarm)
      ? {
          AlarmRule: alarm.definition.rule.text,
          TriggeringChildren: triggeringChildren(transition),
        }
      : { Trigger: simCloudWatchAlarmTrigger(alarm.definition) }),
  });
}

/**
 * The ARNs of the alarms a composite alarm's reason data names.
 *
 * SetAlarmState can give a composite alarm reason data of any shape.
 */
function triggeringChildren({
  reasonData = "{}",
}: SimCloudWatchAlarmTransition): readonly string[] {
  const triggering = property(JSON.parse(reasonData), "triggeringAlarms");

  return Array.isArray(triggering)
    ? triggering
        .map((alarm: unknown) => property(alarm, "arn"))
        .filter((arn) => typeof arn === "string")
    : [];
}

function property(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null
    ? Object.entries(value).find(([key]) => key === name)?.[1]
    : undefined;
}
