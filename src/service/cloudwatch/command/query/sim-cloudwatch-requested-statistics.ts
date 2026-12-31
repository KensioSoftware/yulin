import {
  SimCloudWatchInvalidParameterCombinationException,
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchMissingRequiredParameterException,
} from "../../error/sim-cloudwatch.error.js";
import {
  requiredSimCloudWatchStat,
  type SimCloudWatchStat,
} from "../../metric/sim-cloudwatch-stat.js";
import { requiredSimCloudWatchStatistic } from "../../metric/sim-cloudwatch-statistic.js";

/**
 * How many extended statistics real CloudWatch takes in one request.
 */
const maximumExtendedStatistics = 10;

/**
 * Read the statistics a GetMetricStatistics request asked for.
 *
 * A request carries `Statistics` or `ExtendedStatistics`, and never both.
 */
export function requiredSimCloudWatchStatistics(
  statistics: readonly string[] = [],
  extendedStatistics: readonly string[] = [],
): readonly SimCloudWatchStat[] {
  if (statistics.length > 0 && extendedStatistics.length > 0) {
    throw new SimCloudWatchInvalidParameterCombinationException(
      "The parameters Statistics and ExtendedStatistics cannot be used in the " +
        "same request.",
    );
  }

  if (extendedStatistics.length > maximumExtendedStatistics) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter ExtendedStatistics may hold at most ` +
        `${maximumExtendedStatistics} statistics.`,
    );
  }

  if (extendedStatistics.length > 0) {
    return extendedStatistics.map((name) => requiredExtended(name));
  }

  if (statistics.length === 0) {
    throw new SimCloudWatchMissingRequiredParameterException(
      "One of the parameters Statistics and ExtendedStatistics must be " +
        "present and not empty.",
    );
  }

  return statistics.map((name) =>
    requiredSimCloudWatchStat(requiredSimCloudWatchStatistic(name)),
  );
}

function requiredExtended(name: string): SimCloudWatchStat {
  const stat = requiredSimCloudWatchStat(name);

  if (!stat.isExtended) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The value ${name} goes in Statistics, and it was given in ` +
        `ExtendedStatistics.`,
    );
  }

  return stat;
}
