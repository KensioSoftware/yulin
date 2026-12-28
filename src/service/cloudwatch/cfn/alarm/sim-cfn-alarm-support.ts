import type { SimCfnPropertyIgnorer } from "../../../cloudformation/resource/ignore/sim-cfn-ignored-property.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isSimCloudWatchAlarmActionSimulated } from "../../command/alarm/sim-cloudwatch-alarm-action-input.js";
import type { SimPutMetricAlarmCommandInput } from "../../command/alarm/alarm.command.js";

/** The periods, in seconds, only a high-resolution alarm takes. */
const highResolutionPeriods: ReadonlySet<number> = new Set([10, 20, 30]);

/**
 * Skip an alarm whose way of deciding its state is absent here.
 *
 * Each of these is a form a real deploy accepts. The Stack records the alarm as
 * skipped and deploys the rest of its Resources.
 */
export function skipUnsimulatedSimCfnAlarm(
  logicalId: string,
  properties: SimCfnTemplateValueRecord,
): void {
  const form = unsimulatedForm(properties);

  if (form !== undefined) {
    throw new Error(
      `Unsupported sim CloudWatch CloudFormation alarm ${logicalId}: ${form}`,
    );
  }
}

/**
 * The alarm without the actions no simulated service carries out.
 *
 * Each action left out is recorded as an ignored property. The alarm still
 * evaluates, and still notifies any SNS topic it names.
 */
export function withoutUnsimulatedSimCfnAlarmActions(
  input: SimPutMetricAlarmCommandInput,
  ignorer: SimCfnPropertyIgnorer,
): SimPutMetricAlarmCommandInput {
  const simulated = (
    name: string,
    actions: readonly string[] | undefined,
  ): readonly string[] | undefined =>
    actions?.filter((action, index) =>
      keepsAction(action, `${name}.${index.toString()}`, ignorer),
    );

  return {
    ...input,
    OKActions: simulated("OKActions", input.OKActions),
    AlarmActions: simulated("AlarmActions", input.AlarmActions),
    InsufficientDataActions: simulated(
      "InsufficientDataActions",
      input.InsufficientDataActions,
    ),
  };
}

function keepsAction(
  action: string,
  path: string,
  ignorer: SimCfnPropertyIgnorer,
): boolean {
  if (isSimCloudWatchAlarmActionSimulated(action)) {
    return true;
  }

  ignorer.ignoreProperty(
    path,
    `the alarm is created without the action ${action}, because an SNS topic ` +
      "is the only alarm action simulated CloudWatch carries out",
  );

  return false;
}

/** What an alarm asks for that is absent here, or undefined for nothing. */
function unsimulatedForm(
  properties: SimCfnTemplateValueRecord,
): string | undefined {
  if (properties["ThresholdMetricId"] !== undefined) {
    return "anomaly detection needs a trained model, and there is none here";
  }

  if (properties["Metrics"] !== undefined) {
    return "metric math and multi-metric alarms are not simulated";
  }

  if (properties["ExtendedStatistic"] !== undefined) {
    return "percentiles and other extended statistics are not simulated";
  }

  return highResolutionPeriods.has(Number(properties["Period"]))
    ? "high-resolution periods are not simulated"
    : undefined;
}
