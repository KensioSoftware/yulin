import type { SimCfnTemplateValue } from "../../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCfnValueShape } from "../../../../cloudformation/template/value/sim-cfn-value-shape.js";

/**
 * The names a CloudFormation EventBridgeConfiguration carries.
 */
const eventBridgeConfigurationNames: ReadonlySet<string> = new Set([
  "EventBridgeEnabled",
]);

/**
 * Read whether a template turns EventBridge on.
 *
 * The request turns it on by stating a configuration with nothing in it, so a
 * template turning it off becomes no configuration at all. CloudFormation
 * requires the property, and an empty configuration fails the stack.
 */
export function simCfnS3EventBridgeConfiguration(
  value: SimCfnTemplateValue,
  shape: SimCfnValueShape,
): object | undefined {
  const record = shape.record(value, "EventBridgeConfiguration");
  shape.knownKeys(
    record,
    eventBridgeConfigurationNames,
    "EventBridgeConfiguration",
  );

  return shape.boolean(record["EventBridgeEnabled"], "EventBridgeEnabled")
    ? {}
    : undefined;
}
