import { SimCloudWatchUnsimulatedInputException } from "../../error/sim-cloudwatch.error.js";

/** The functions CloudWatch has and this simulation does not compute. */
const unsimulatedFunctions: ReadonlySet<string> = new Set([
  "ANOMALY_DETECTION_BAND",
  "DB_PERF_INSIGHTS",
  "INSIGHT_RULE_METRIC",
  "LAMBDA",
  "REMOVE_EMPTY",
  "SEARCH",
  "SERVICE_QUOTA",
  "SLICE",
  "SORT",
]);

/**
 * Refuse a function this simulation does not compute.
 */
export function refuseUnsimulatedSimCloudWatchFunction(name: string): void {
  if (unsimulatedFunctions.has(name)) {
    throw new SimCloudWatchUnsimulatedInputException(
      `The metric math function ${name} is not simulated.`,
    );
  }
}
