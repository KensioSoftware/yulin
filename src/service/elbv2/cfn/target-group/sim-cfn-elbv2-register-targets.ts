import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import { SimElbV2TargetFunctionNotFoundException } from "../../error/sim-elbv2.error.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import type { SimElbV2TargetGroup } from "../../target-group/sim-elbv2-target-group.js";
import type { SimElbV2TargetDescription } from "../../target-group/sim-elbv2-target.js";

/**
 * Register the targets a TargetGroup Resource declared, if it declared any.
 *
 * A function this simulation does not hold may have been deployed by something
 * else. The group is left empty and the Resource records why. A function that
 * is here and grants the load balancer nothing fails the deployment, as it does
 * on AWS.
 */
export async function simCfnElbV2RegisterTargets(
  elbV2: SimElbV2,
  resource: SimCfnResource,
  targetGroup: SimElbV2TargetGroup,
  targets: readonly SimElbV2TargetDescription[] | undefined,
  options: SimCfnResourceCallerOptions,
): Promise<void> {
  if (targets === undefined || targets.length === 0) {
    return;
  }

  try {
    await elbV2.registerTargets(
      { input: { TargetGroupArn: targetGroup.arn, Targets: targets } },
      options,
    );
  } catch (error) {
    if (!(error instanceof SimElbV2TargetFunctionNotFoundException)) {
      throw error;
    }

    resource.ignoreProperty("Targets", error.message);
  }
}
