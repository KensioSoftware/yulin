import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
} from "../../error/sim-cloudwatch.error.js";
import { requiredSimCloudWatchName } from "../../metric/sim-cloudwatch-name.js";

/** The most alarms one request names. */
const maximumNames = 100;

/**
 * Read the alarms a request names, refusing a request naming none.
 */
export function requiredSimCloudWatchAlarmNames(
  alarmNames: readonly string[] = [],
): readonly string[] {
  if (alarmNames.length === 0) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "The parameter AlarmNames must be present and not empty.",
    );
  }

  if (alarmNames.length > maximumNames) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter AlarmNames may hold at most ${maximumNames} names.`,
    );
  }

  return alarmNames.map((alarmName) =>
    requiredSimCloudWatchName("AlarmNames", alarmName),
  );
}
