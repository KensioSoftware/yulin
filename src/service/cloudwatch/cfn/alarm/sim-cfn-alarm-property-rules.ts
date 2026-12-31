import type { SimCfnPropertyIgnorer } from "../../../cloudformation/resource/ignore/sim-cfn-ignored-property.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/** The properties both alarm Resource types are read from. */
const commonProperties = [
  "ActionsEnabled",
  "AlarmActions",
  "AlarmDescription",
  "AlarmName",
  "InsufficientDataActions",
  "OKActions",
  "Tags",
];

const suppressorReason =
  "action suppression is not simulated, and the alarm always carries out its " +
  "actions";

/**
 * What a Resource type is read from, and the properties it has that this
 * simulation leaves unread, with why.
 */
interface SimCfnAlarmPropertyRules {
  readonly read: ReadonlySet<string>;
  readonly unsimulated: ReadonlyMap<string, string>;
}

/** The rules of each alarm Resource type. */
export type SimCfnAlarmResourceType = "Alarm" | "CompositeAlarm";

const metricAlarmRules: SimCfnAlarmPropertyRules = {
  read: new Set([
    ...commonProperties,
    "ComparisonOperator",
    "DatapointsToAlarm",
    "Dimensions",
    "EvaluateLowSampleCountPercentile",
    "EvaluationPeriods",
    "ExtendedStatistic",
    "MetricName",
    "Metrics",
    "Namespace",
    "Period",
    "Statistic",
    "Threshold",
    "ThresholdMetricId",
    "TreatMissingData",
    "Unit",
  ]),
  unsimulated: new Map([
    ["WarmUpConfiguration", "alarm warm-up periods are not simulated"],
    ["EvaluationWindow", "every alarm here has a sliding window"],
    ["ActionConfiguration", "alarm tags are not added to notifications"],
  ]),
};

const compositeAlarmRules: SimCfnAlarmPropertyRules = {
  read: new Set([...commonProperties, "AlarmRule"]),
  unsimulated: new Map([
    ["ActionsSuppressor", suppressorReason],
    ["ActionsSuppressorExtensionPeriod", suppressorReason],
    ["ActionsSuppressorWaitPeriod", suppressorReason],
  ]),
};

/**
 * Record every property an alarm Resource is created without.
 *
 * They are recorded rather than refused, unlike the same parameters on the
 * commands. The alarm still evaluates and still carries out its actions.
 */
export function ignoreUnsimulatedSimCfnAlarmProperties(
  resourceType: SimCfnAlarmResourceType,
  properties: SimCfnTemplateValueRecord,
  ignorer: SimCfnPropertyIgnorer,
): void {
  const { read, unsimulated } =
    resourceType === "Alarm" ? metricAlarmRules : compositeAlarmRules;

  const unread = Object.keys(properties).filter((name) => !read.has(name));

  for (const name of unread) {
    const reason = unsimulated.get(name);

    ignorer.ignoreProperty(
      name,
      reason === undefined
        ? `${name} is not a property simulated CloudWatch knows about, so the ` +
            `alarm is created without it`
        : `${name} is a real AWS::CloudWatch::${resourceType} property ` +
            `simulated CloudWatch does not act on: ${reason}`,
    );
  }
}
