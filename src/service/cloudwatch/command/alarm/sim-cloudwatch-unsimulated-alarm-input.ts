import { SimCloudWatchUnsimulatedInputException } from "../../error/sim-cloudwatch.error.js";
import type { SimPutMetricAlarmCommandInput } from "./alarm.command.js";

/**
 * The alarm inputs real CloudWatch accepts and this does not carry out, and
 * why.
 */
const reasons: readonly (readonly [
  keyof SimPutMetricAlarmCommandInput,
  string,
])[] = [
  [
    "ThresholdMetricId",
    "anomaly detection alarms need a trained model, and there is none here",
  ],
  ["EvaluationCriteria", "PromQL alarms are not simulated"],
  ["EvaluationInterval", "it only applies to PromQL alarms"],
  ["WarmUpConfiguration", "alarm warm-up periods are not simulated"],
  [
    "ActionConfiguration",
    "an alarm's tags are not added to its notifications here",
  ],
];

/**
 * Refuse the inputs this does not carry out.
 *
 * Every one of them changes what the alarm watches, how it decides or what it
 * sends. An alarm that took one and ignored it would sit in a test looking
 * configured and doing something else.
 */
export function refuseUnsimulatedSimCloudWatchAlarmInput(
  input: SimPutMetricAlarmCommandInput,
): void {
  for (const [field, because] of reasons) {
    // oxlint-disable-next-line security/detect-object-injection
    if (input[field] !== undefined) {
      throw new SimCloudWatchUnsimulatedInputException(
        `The parameter ${field} is not simulated: ${because}.`,
      );
    }
  }

  const window = input.EvaluationWindow;

  // A sliding window is what an alarm has when the parameter is left out.
  if (window !== undefined && !("SlidingWindow" in window)) {
    throw new SimCloudWatchUnsimulatedInputException(
      "The parameter EvaluationWindow is not simulated: an alarm here has a " +
        "SlidingWindow, and wall clock windows are not simulated.",
    );
  }
}
