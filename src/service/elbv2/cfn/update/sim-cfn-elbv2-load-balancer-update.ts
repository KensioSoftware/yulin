import { simCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import type { SimElbV2LoadBalancer } from "../../load-balancer/sim-elbv2-load-balancer.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import { SimCfnElbV2LoadBalancerProperties } from "../load-balancer/sim-cfn-elbv2-load-balancer-properties.js";

/**
 * Apply a changed LoadBalancer Resource to the deployed load balancer.
 *
 * The address type is the only property of a deployed load balancer this
 * simulation holds that a stack can change. The others are recorded as ignored,
 * as they are on a create.
 */
export async function simCfnElbV2UpdateLoadBalancer(
  elbV2: SimElbV2,
  loadBalancer: SimElbV2LoadBalancer,
  updated: SimCfnResource,
  context: SimCloudFormationResourceInPlaceUpdateContext,
): Promise<void> {
  const declared = new SimCfnElbV2LoadBalancerProperties({
    resource: updated,
    properties: context.updatedResolvedProperties,
  });
  const { IpAddressType: ipAddressType = "ipv4" } =
    declared.createLoadBalancerInput();

  declared.recordIgnoredProperties();

  if (ipAddressType !== loadBalancer.view().IpAddressType) {
    await elbV2.setIpAddressType(
      {
        input: {
          LoadBalancerArn: loadBalancer.arn,
          IpAddressType: ipAddressType,
        },
      },
      simCfnResourceCallerOptions(context.caller),
    );
  }
}
