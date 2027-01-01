import { SimAwsCloudWatchAlarmTargets } from "../../cloudwatch/alarm/action/sim-aws-cloudwatch-alarm-targets.js";
import type { SimCloudWatchAlarmTargets } from "../../cloudwatch/alarm/action/sim-cloudwatch-alarm-targets.js";
import type { SimAwsAccountRegionScope } from "../sim-aws-account-region-scope.js";
import type { SimAws } from "../sim-aws.js";

/**
 * What simulated CloudWatch reaches for in the rest of the simulation.
 */
interface SimAwsCloudWatchCollaborators {
  readonly alarmTargets: SimCloudWatchAlarmTargets;
}

/**
 * Build the collaborators simulated CloudWatch takes beyond the scoped ones
 * every service gets.
 *
 * An alarm publishes to an SNS topic or invokes a Lambda function, and its
 * change of state goes on the default event bus. All three are looked up when
 * the alarm fires. An alarm can name a topic created after it, and building
 * CloudWatch never reaches another service as it is built.
 */
export function simAwsCloudWatchCollaborators(
  simAws: SimAws,
  accountRegionScope: SimAwsAccountRegionScope,
): SimAwsCloudWatchCollaborators {
  return {
    alarmTargets: new SimAwsCloudWatchAlarmTargets({
      simAws,
      accountRegionScope,
    }),
  };
}
