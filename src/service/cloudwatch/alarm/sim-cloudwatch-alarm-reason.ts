import type { SimCloudWatchAlarmDefinition } from "./sim-cloudwatch-alarm-definition.js";
import type {
  SimCloudWatchAlarmDatapoint,
  SimCloudWatchEvaluation,
} from "./sim-cloudwatch-alarm-evaluation.js";
import type { SimCloudWatchAlarmState } from "./sim-cloudwatch-alarm-state.js";
import type { SimCloudWatchComparisonOperator } from "./sim-cloudwatch-comparison.js";
import type { SimCloudWatchMissingDataTreatment } from "./sim-cloudwatch-missing-data.js";
import {
  simCloudWatchCounted,
  simCloudWatchDecimal,
  simCloudWatchPeriodText,
  simCloudWatchTimestamp,
} from "./sim-cloudwatch-alarm-text.js";

const comparisonText: Readonly<
  Record<SimCloudWatchComparisonOperator, string>
> = {
  GreaterThanOrEqualToThreshold: "greater than or equal to",
  GreaterThanThreshold: "greater than",
  LessThanThreshold: "less than",
  LessThanOrEqualToThreshold: "less than or equal to",
};

/** How a reason names the treatment that gave missing data a side. */
const treatmentText: ReadonlyMap<SimCloudWatchMissingDataTreatment, string> =
  new Map([
    ["breaching", "Breaching"],
    ["notBreaching", "NonBreaching"],
  ]);

/**
 * Why an alarm moved to a state, in the words real CloudWatch uses.
 */
export function simCloudWatchAlarmReason(
  state: SimCloudWatchAlarmState,
  evaluation: SimCloudWatchEvaluation,
  definition: SimCloudWatchAlarmDefinition,
): string {
  const { evaluationPeriods, treatMissingData } = definition;
  const { datapoints, missing } = evaluation;

  if (state === "INSUFFICIENT_DATA") {
    return (
      `Insufficient Data: ` +
      `${simCloudWatchCounted(evaluationPeriods, "datapoint")} ` +
      `${wasOrWere(evaluationPeriods)} unknown.`
    );
  }

  const treatment = treatmentText.get(treatMissingData);
  const treated =
    missing === 0 || treatment === undefined
      ? ""
      : `${simCloudWatchCounted(missing, "missing datapoint")} ` +
        `${wasOrWere(missing)} treated as [${treatment}]`;

  if (datapoints.length === 0) {
    return (
      `Threshold Crossed: no datapoints were received for ` +
      `${simCloudWatchCounted(evaluationPeriods, "period")} and ${treated}.`
    );
  }

  return (
    `Threshold Crossed: ${treated === "" ? "" : `${treated} and `}` +
    `${countedDatapoints(state, datapoints, definition)} ` +
    `(minimum ${neededFor(state, definition)} transition).`
  );
}

/** The datapoints on the side the alarm moved to, newest first. */
function countedDatapoints(
  state: SimCloudWatchAlarmState,
  datapoints: readonly SimCloudWatchAlarmDatapoint[],
  {
    evaluationPeriods,
    comparisonOperator,
    threshold,
  }: SimCloudWatchAlarmDefinition,
): string {
  const breaches = state === "ALARM";
  const counted = datapoints
    .filter((datapoint) => datapoint.breaches === breaches)
    .toReversed();
  const values = counted.map(
    ({ value, start }) =>
      `${simCloudWatchDecimal(value)} (${simCloudWatchPeriodText(start)})`,
  );

  // oxlint-disable-next-line security/detect-object-injection
  const comparison = comparisonText[comparisonOperator];

  return (
    `${String(counted.length)} out of the last ` +
    `${String(evaluationPeriods)} datapoints [${values.join(", ")}] ` +
    `${wasOrWere(counted.length)} ${breaches ? "" : "not "}` +
    `${comparison} the threshold ` +
    `(${simCloudWatchDecimal(threshold)})`
  );
}

function neededFor(
  state: SimCloudWatchAlarmState,
  { evaluationPeriods, datapointsToAlarm }: SimCloudWatchAlarmDefinition,
): string {
  return state === "ALARM"
    ? `${simCloudWatchCounted(datapointsToAlarm, "datapoint")} for OK -> ALARM`
    : `${simCloudWatchCounted(
        evaluationPeriods - datapointsToAlarm + 1,
        "datapoint",
      )} for ALARM -> OK`;
}

function wasOrWere(count: number): string {
  return count === 1 ? "was" : "were";
}

/**
 * The same reason as the JSON real CloudWatch puts in `StateReasonData`.
 */
export function simCloudWatchAlarmReasonData(
  { datapoints }: SimCloudWatchEvaluation,
  definition: SimCloudWatchAlarmDefinition,
  now: Date,
): string {
  const { watches } = definition;
  const [oldest] = datapoints;

  return JSON.stringify({
    version: "1.0",
    queryDate: simCloudWatchTimestamp(now),
    startDate:
      oldest === undefined ? undefined : simCloudWatchTimestamp(oldest.start),
    unit: watches.kind === "metric" ? watches.query.unit : undefined,
    statistic: watches.kind === "metric" ? watches.query.stat.name : undefined,
    period: definition.period,
    recentDatapoints: datapoints.map(({ value }) => value),
    threshold: definition.threshold,
    evaluatedDatapoints: datapoints.toReversed().map(({ start, value }) => ({
      timestamp: simCloudWatchTimestamp(start),
      value,
    })),
  });
}
