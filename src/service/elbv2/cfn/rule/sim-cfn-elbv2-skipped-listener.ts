import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";

/**
 * Refuse a rule on a listener the stack skipped, in the words that make sim
 * CloudFormation skip the rule as well.
 *
 * There is no listener to put the rule on, and failing for that would take the
 * rest of the stack down with it.
 */
export function assertSimCfnElbV2ListenerCreated(
  rule: SimCfnResource,
  resources: ReadonlyMap<string, SimCfnResource>,
): void {
  const skipped = rule
    .dependencies()
    .map((logicalId) => resources.get(logicalId))
    .find(
      (dependency) =>
        dependency?.type === "AWS::ElasticLoadBalancingV2::Listener" &&
        dependency.skipped,
    );

  if (skipped !== undefined) {
    throw new Error(
      `Unsupported sim ELBv2 CloudFormation Resource ListenerRule on ` +
        `${skipped.logicalId}, a listener that was skipped`,
    );
  }
}
