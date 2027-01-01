import { parseSimCfnResourceRefDependencies } from "../../../cloudformation/resource/dependency/sim-cfn-resource-dependencies.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";

/**
 * Refuse a rule on a listener the stack skipped, in the words that make sim
 * CloudFormation skip the rule as well.
 *
 * There is no listener to put the rule on, and failing for that would take the
 * rest of the stack down with it. Only the listener `ListenerArn` names counts.
 * A `DependsOn` naming a skipped listener leaves the rule where it is.
 */
export function assertSimCfnElbV2ListenerCreated(
  rule: SimCfnResource,
  resources: ReadonlyMap<string, SimCfnResource>,
): void {
  const skipped = parseSimCfnResourceRefDependencies(
    { ListenerArn: rule.properties["ListenerArn"] ?? null },
    new Set(resources.keys()),
  )
    .map((logicalId) => resources.get(logicalId))
    .find((listener) => listener?.skipped === true);

  if (skipped !== undefined) {
    throw new Error(
      `Unsupported sim ELBv2 CloudFormation Resource ListenerRule on ` +
        `${skipped.logicalId}, a listener that was skipped`,
    );
  }
}
