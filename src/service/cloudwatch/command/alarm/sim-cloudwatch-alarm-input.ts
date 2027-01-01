import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type { SimCloudWatchAlarmDefinition } from "../../alarm/sim-cloudwatch-alarm-definition.js";
import { requiredSimCloudWatchComparisonOperator } from "../../alarm/sim-cloudwatch-comparison.js";
import { simCloudWatchMissingDataOrDefault } from "../../alarm/sim-cloudwatch-missing-data.js";
import type { SimPutMetricAlarmCommandInput } from "./alarm.command.js";
import { readSimCloudWatchAlarmSettings } from "./sim-cloudwatch-alarm-action-input.js";
import {
  requiredSimCloudWatchThreshold,
  requiredSimCloudWatchWholeNumber,
  requireSimCloudWatchEvaluationSpan,
  simCloudWatchDatapointsToAlarm,
} from "./sim-cloudwatch-alarm-numbers.js";
import { refuseUnsimulatedSimCloudWatchAlarmInput } from "./sim-cloudwatch-unsimulated-alarm-input.js";
import { readSimCloudWatchWatched } from "./sim-cloudwatch-watched-input.js";

/**
 * Read what an alarm watches for, refusing what real CloudWatch would refuse.
 */
export function readSimCloudWatchAlarmDefinition(
  input: SimPutMetricAlarmCommandInput,
  accountId: SimAwsAccountId,
): SimCloudWatchAlarmDefinition {
  refuseUnsimulatedSimCloudWatchAlarmInput(input);

  const settings = readSimCloudWatchAlarmSettings(input);
  const { watches, period } = readSimCloudWatchWatched(input, accountId);
  const evaluationPeriods = requiredSimCloudWatchWholeNumber(
    "EvaluationPeriods",
    input.EvaluationPeriods,
  );

  requireSimCloudWatchEvaluationSpan(period, evaluationPeriods);

  return {
    ...settings,
    type: "MetricAlarm",
    watches,
    period,
    evaluationPeriods,
    datapointsToAlarm: simCloudWatchDatapointsToAlarm(
      input.DatapointsToAlarm,
      evaluationPeriods,
    ),
    threshold: requiredSimCloudWatchThreshold(input.Threshold),
    comparisonOperator: requiredSimCloudWatchComparisonOperator(
      input.ComparisonOperator,
    ),
    treatMissingData: simCloudWatchMissingDataOrDefault(input.TreatMissingData),
  };
}
