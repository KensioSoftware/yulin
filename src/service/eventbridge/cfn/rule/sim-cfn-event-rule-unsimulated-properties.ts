import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Record what a template says about a rule that decides nothing here.
 *
 * `RoleArn` is the whole list. A target carries the role its rule reaches it
 * as, in a `RoleArn` of its own.
 */
export function recordUnsimulatedEventRuleProperties(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): void {
  if (Object.hasOwn(properties, "RoleArn")) {
    resource.ignoreProperty(
      "RoleArn",
      "a rule's own RoleArn is not simulated, and each target is reached as " +
        "the RoleArn the target carries",
    );
  }
}
