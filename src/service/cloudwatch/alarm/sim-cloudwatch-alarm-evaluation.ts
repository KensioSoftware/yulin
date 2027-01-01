import type { SimCloudWatchAlarmDefinition } from "./sim-cloudwatch-alarm-definition.js";
import type { SimCloudWatchAlarmPeriod } from "./sim-cloudwatch-alarm-periods.js";
import type { SimCloudWatchAlarmState } from "./sim-cloudwatch-alarm-state.js";
import { simCloudWatchBreaches } from "./sim-cloudwatch-comparison.js";

/**
 * A period holding a value, and whether the value breaches.
 */
export interface SimCloudWatchAlarmDatapoint {
  readonly start: Date;
  readonly value: number;
  readonly breaches: boolean;
}

/**
 * What an evaluation decided, and what it decided on.
 */
export interface SimCloudWatchEvaluation {
  /** Undefined where the alarm keeps the state it has. */
  readonly state: SimCloudWatchAlarmState | undefined;

  /** The datapoints counted, oldest first. */
  readonly datapoints: readonly SimCloudWatchAlarmDatapoint[];

  /** How many periods short of `EvaluationPeriods` they are. */
  readonly missing: number;
}

/**
 * Decide what the periods an alarm read, oldest first, make its state.
 *
 * Enough datapoints for `EvaluationPeriods` decide the state on their own, and
 * the most recent ones are used wherever they fall in the range. With fewer,
 * `TreatMissingData` decides what the rest count as.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html
 */
export function evaluateSimCloudWatchAlarm(
  periods: readonly SimCloudWatchAlarmPeriod[],
  definition: SimCloudWatchAlarmDefinition,
): SimCloudWatchEvaluation {
  const { evaluationPeriods, threshold, comparisonOperator } = definition;
  const datapoints = periods
    .filter(
      (period): period is typeof period & { readonly value: number } =>
        period.value !== undefined,
    )
    .slice(-evaluationPeriods)
    .map(({ start, value }) => ({
      start,
      value,
      breaches: simCloudWatchBreaches(value, threshold, comparisonOperator),
    }));

  return {
    state: stateFor(periods, datapoints, definition),
    datapoints,
    missing: evaluationPeriods - datapoints.length,
  };
}

function stateFor(
  periods: readonly SimCloudWatchAlarmPeriod[],
  datapoints: readonly SimCloudWatchAlarmDatapoint[],
  definition: SimCloudWatchAlarmDefinition,
): SimCloudWatchAlarmState | undefined {
  const { evaluationPeriods, datapointsToAlarm, treatMissingData } = definition;
  const missing = evaluationPeriods - datapoints.length;
  const breaching =
    datapoints.filter(({ breaches }) => breaches).length +
    (treatMissingData === "breaching" ? missing : 0);

  if (breaching >= datapointsToAlarm) {
    return "ALARM";
  }

  const isDecided =
    missing === 0 ||
    treatMissingData === "breaching" ||
    treatMissingData === "notBreaching" ||
    datapoints.some(({ breaches }) => !breaches);

  if (isDecided) {
    return "OK";
  }

  return treatMissingData === "ignore"
    ? undefined
    : stateOfSparseData(periods, datapoints, datapointsToAlarm);
}

/**
 * The state where every datapoint there is breaches and there are too few of
 * them to count.
 *
 * The alarm still fires once the oldest of them is `DatapointsToAlarm` periods
 * old. Until then it is OK, because the next datapoint may not breach.
 */
function stateOfSparseData(
  periods: readonly SimCloudWatchAlarmPeriod[],
  datapoints: readonly SimCloudWatchAlarmDatapoint[],
  datapointsToAlarm: number,
): SimCloudWatchAlarmState {
  if (datapoints.length === 0) {
    return "INSUFFICIENT_DATA";
  }

  const oldest = periods.findIndex(({ value }) => value !== undefined);

  return periods.length - oldest >= datapointsToAlarm ? "ALARM" : "OK";
}
