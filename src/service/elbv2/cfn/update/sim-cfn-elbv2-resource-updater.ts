import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import type { SimElbV2ListenerRule } from "../../listener/rule/sim-elbv2-listener-rule.js";
import type { SimElbV2Listener } from "../../listener/sim-elbv2-listener.js";
import type { SimElbV2LoadBalancer } from "../../load-balancer/sim-elbv2-load-balancer.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import type { SimElbV2TargetGroup } from "../../target-group/sim-elbv2-target-group.js";
import { simCfnElbV2UpdateListener } from "./sim-cfn-elbv2-listener-update.js";
import { simCfnElbV2UpdateListenerRule } from "./sim-cfn-elbv2-listener-rule-update.js";
import { simCfnElbV2UpdateLoadBalancer } from "./sim-cfn-elbv2-load-balancer-update.js";
import { SimCfnElbV2TargetGroupUpdater } from "./sim-cfn-elbv2-target-group-updater.js";

/**
 * Applies a changed ELBv2 Resource to the load balancer, target group, listener
 * or rule it deployed.
 *
 * The deployed resource keeps its ARN, and a load balancer its DNS name. The
 * Resources naming it are left alone. Each change goes through the
 * command an SDK caller would use, and the deploying caller needs permission
 * for the ones a change calls for.
 */
export class SimCfnElbV2ResourceUpdater {
  private readonly elbV2: SimElbV2;
  private readonly targetGroups: SimCfnElbV2TargetGroupUpdater;

  constructor(elbV2: SimElbV2) {
    this.elbV2 = elbV2;
    this.targetGroups = new SimCfnElbV2TargetGroupUpdater(elbV2);
  }

  /**
   * Apply the new Resource definition to the deployed resource.
   */
  async update(
    resourceTypeName: string,
    current: SimCfnResource,
    updated: SimCfnResource,
    context: SimCloudFormationResourceInPlaceUpdateContext,
  ): Promise<object | undefined> {
    const deployed = current.simResource;

    switch (resourceTypeName) {
      case "LoadBalancer": {
        await simCfnElbV2UpdateLoadBalancer(
          this.elbV2,
          deployed as SimElbV2LoadBalancer,
          updated,
          context,
        );
        break;
      }
      case "TargetGroup": {
        await this.targetGroups.update(
          deployed as SimElbV2TargetGroup,
          updated,
          context,
        );
        break;
      }
      case "Listener": {
        await simCfnElbV2UpdateListener(
          this.elbV2,
          deployed as SimElbV2Listener,
          updated,
          context,
        );
        break;
      }
      default: {
        // The one type left of the four simCfnElbV2UpdatesInPlace claims.
        await simCfnElbV2UpdateListenerRule(
          this.elbV2,
          deployed as SimElbV2ListenerRule,
          updated,
          context,
        );
      }
    }

    return deployed;
  }
}
