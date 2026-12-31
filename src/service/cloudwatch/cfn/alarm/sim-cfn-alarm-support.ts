import type { SimCfnPropertyIgnorer } from "../../../cloudformation/resource/ignore/sim-cfn-ignored-property.type.js";
import { simCloudWatchAlarmActionKind } from "../../alarm/action/sim-cloudwatch-alarm-action-kind.js";
import { SimCloudWatchUnsimulatedInputException } from "../../error/sim-cloudwatch.error.js";

/** The three action lists of either kind of alarm request. */
interface SimCfnAlarmActionLists {
  readonly OKActions?: readonly string[] | undefined;
  readonly AlarmActions?: readonly string[] | undefined;
  readonly InsufficientDataActions?: readonly string[] | undefined;
}

/**
 * Create an alarm, skipping one whose way of deciding its state is absent here.
 *
 * Real CloudWatch accepts it. The Stack records the alarm as skipped and
 * deploys the rest of its Resources.
 */
export async function skippingUnsimulatedSimCfnAlarm(
  logicalId: string,
  create: () => Promise<unknown>,
): Promise<void> {
  try {
    await create();
  } catch (error) {
    if (error instanceof SimCloudWatchUnsimulatedInputException) {
      throw new TypeError(
        `Unsupported sim CloudWatch CloudFormation alarm ${logicalId}: ${
          error.message
        }`,
        { cause: error },
      );
    }

    throw error;
  }
}

/**
 * The alarm without the actions no simulated service carries out.
 *
 * Each action left out is recorded as an ignored property. The alarm still
 * evaluates, and still carries out the actions it keeps.
 */
export function withoutUnsimulatedSimCfnAlarmActions<
  Input extends SimCfnAlarmActionLists,
>(input: Input, ignorer: SimCfnPropertyIgnorer): Input {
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
  if (simCloudWatchAlarmActionKind(action) !== undefined) {
    return true;
  }

  ignorer.ignoreProperty(
    path,
    `the alarm is created without the action ${action}, because simulated ` +
      "CloudWatch only notifies SNS topics and invokes Lambda functions",
  );

  return false;
}
