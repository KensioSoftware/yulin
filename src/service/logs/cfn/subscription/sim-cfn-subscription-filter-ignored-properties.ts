import type { SimCfnPropertyIgnorer } from "../../../cloudformation/resource/ignore/sim-cfn-ignored-property.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/** The properties a subscription filter Resource is created from. */
const actedOnProperties = new Set([
  "LogGroupName",
  "FilterName",
  "FilterPattern",
  "DestinationArn",
  "RoleArn",
  "Distribution",
]);

/**
 * The real AWS::Logs::SubscriptionFilter properties this simulation records and
 * does not act on, and why each one is left alone.
 */
const unsimulatedSubscriptionPropertyReasons = new Map<string, string>([
  [
    "ApplyOnTransformedLogs",
    "log transformers are absent, so every filter matches the event as it was " +
      "written",
  ],
  [
    "FieldSelectionCriteria",
    "it selects events by system field, such as the source account of a " +
      "cross-account log group, and an event here carries none",
  ],
  [
    "EmitSystemFields",
    "an event here carries no system fields, so there are none to deliver",
  ],
]);

/**
 * Record the properties a subscription filter is created without acting on.
 */
export function ignoreSubscriptionFilterProperties(
  properties: SimCfnTemplateValueRecord,
  ignorer: SimCfnPropertyIgnorer,
): void {
  for (const name of Object.keys(properties)) {
    if (!actedOnProperties.has(name)) {
      ignorer.ignoreProperty(name, ignoredReason(name));
    }
  }
}

/**
 * Why a property was not acted on.
 */
function ignoredReason(name: string): string {
  const reason = unsimulatedSubscriptionPropertyReasons.get(name);

  return reason === undefined
    ? `${name} is not a property simulated CloudWatch Logs knows about, so ` +
        `the subscription filter is created without it`
    : `${name} is a real AWS::Logs::SubscriptionFilter property simulated ` +
        `CloudWatch Logs does not act on: ${reason}`;
}
