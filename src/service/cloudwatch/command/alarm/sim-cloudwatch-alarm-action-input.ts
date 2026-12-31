import { simCloudWatchAlarmActionKind } from "../../alarm/action/sim-cloudwatch-alarm-action-kind.js";
import type { SimCloudWatchAlarmSettings } from "../../alarm/sim-cloudwatch-alarm-definition.js";
import { SimCloudWatchInvalidParameterValueException } from "../../error/sim-cloudwatch.error.js";
import { requiredSimCloudWatchName } from "../../metric/sim-cloudwatch-name.js";

/**
 * How many actions real CloudWatch allows in one of an alarm's three lists.
 */
const maximumActions = 5;

const maximumDescriptionLength = 1024;

/**
 * What PutMetricAlarm and PutCompositeAlarm both take.
 */
interface SimCloudWatchAlarmSettingsInput {
  readonly AlarmName?: string | undefined;
  readonly AlarmDescription?: string | undefined;
  readonly ActionsEnabled?: boolean | undefined;
  readonly OKActions?: readonly string[] | undefined;
  readonly AlarmActions?: readonly string[] | undefined;
  readonly InsufficientDataActions?: readonly string[] | undefined;
}

/**
 * Read an alarm's name, its description and its actions.
 */
export function readSimCloudWatchAlarmSettings(
  input: SimCloudWatchAlarmSettingsInput,
): SimCloudWatchAlarmSettings {
  const { AlarmDescription: alarmDescription } = input;

  if ((alarmDescription?.length ?? 0) > maximumDescriptionLength) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter AlarmDescription must be at most ` +
        `${maximumDescriptionLength} characters long.`,
    );
  }

  return {
    alarmName: requiredSimCloudWatchName("AlarmName", input.AlarmName),
    alarmDescription,
    actionsEnabled: input.ActionsEnabled ?? true,
    alarmActions: alarmActions("AlarmActions", input.AlarmActions),
    okActions: alarmActions("OKActions", input.OKActions),
    insufficientDataActions: alarmActions(
      "InsufficientDataActions",
      input.InsufficientDataActions,
    ),
  };
}

/**
 * Read one of an alarm's action lists.
 *
 * An action this simulation does not carry out is refused rather than stored
 * and ignored. Real CloudWatch would scale a group or stop an instance, and an
 * alarm here that quietly did nothing instead would let a test assert its
 * alarm fired while the thing the alarm exists to do never happened.
 */
function alarmActions(
  field: string,
  actions: readonly string[] = [],
): readonly string[] {
  if (actions.length > maximumActions) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter ${field} may hold at most ${maximumActions} actions, ` +
        `and ${actions.length} were given.`,
    );
  }

  for (const action of actions) {
    if (simCloudWatchAlarmActionKind(action) === undefined) {
      throw new SimCloudWatchInvalidParameterValueException(
        `The action ${action} in ${field} is not simulated: an alarm here ` +
          `notifies an SNS topic or invokes a Lambda function. Auto Scaling, ` +
          `EC2, Systems Manager and Amazon Q Developer actions are out of ` +
          `scope.`,
      );
    }
  }

  return actions;
}
