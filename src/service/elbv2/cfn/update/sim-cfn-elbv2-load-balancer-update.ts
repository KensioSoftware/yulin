import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import type { SimElbV2LoadBalancer } from "../../load-balancer/sim-elbv2-load-balancer.js";
import { SimCfnElbV2LoadBalancerProperties } from "../load-balancer/sim-cfn-elbv2-load-balancer-properties.js";

/**
 * Apply a changed LoadBalancer Resource to the deployed load balancer.
 *
 * The address type is the only property of a deployed load balancer this
 * simulation holds that a stack can change. The others are recorded as ignored,
 * as they are on a create.
 */
export function simCfnElbV2UpdateLoadBalancer(
  loadBalancer: SimElbV2LoadBalancer,
  updated: SimCfnResource,
  context: SimCloudFormationResourceInPlaceUpdateContext,
): void {
  const declared = new SimCfnElbV2LoadBalancerProperties({
    resource: updated,
    properties: context.updatedResolvedProperties,
  });
  const { IpAddressType: ipAddressType } = declared.createLoadBalancerInput();

  declared.recordIgnoredProperties();
  loadBalancer.changeIpAddressType(ipAddressType);
}
