import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type {
  SimCloudWatchAlarmStanding,
  SimCloudWatchAlarmTransition,
  SimCloudWatchAnyAlarm,
} from "../sim-cloudwatch-alarm.js";
import { simCloudWatchTimestamp } from "../sim-cloudwatch-alarm-text.js";
import { simCloudWatchAlarmConfiguration } from "./sim-cloudwatch-alarm-configuration.js";

/**
 * The `alarmData` a Lambda action is given, which is also the `detail` of a
 * state change event.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-eventbridge.html
 */
export function simCloudWatchAlarmData(
  alarm: SimCloudWatchAnyAlarm,
  transition: SimCloudWatchAlarmTransition,
): object {
  return {
    alarmName: alarm.name,
    state: standingDocument(transition),
    previousState: standingDocument(transition.previous),
    configuration: simCloudWatchAlarmConfiguration(alarm),
  };
}

/**
 * The event a Lambda function named as an alarm action is invoked with.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-actions-Lambda.html
 */
export function simCloudWatchAlarmLambdaEvent(
  alarm: SimCloudWatchAnyAlarm,
  transition: SimCloudWatchAlarmTransition,
  scope: SimAwsAccountRegionScope,
): object {
  return {
    source: "aws.cloudwatch",
    alarmArn: alarm.arn,
    accountId: scope.accountId,
    time: simCloudWatchTimestamp(transition.at),
    region: scope.regionName,
    alarmData: simCloudWatchAlarmData(alarm, transition),
  };
}

function standingDocument({
  state,
  reason,
  reasonData,
  at,
}: SimCloudWatchAlarmStanding): object {
  return {
    value: state,
    reason,
    reasonData,
    timestamp: simCloudWatchTimestamp(at),
  };
}
