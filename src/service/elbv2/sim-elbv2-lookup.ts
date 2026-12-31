import type { SimElbV2ListenerRule } from "./listener/rule/sim-elbv2-listener-rule.js";
import type { SimElbV2Listener } from "./listener/sim-elbv2-listener.js";
import type { SimElbV2LoadBalancer } from "./load-balancer/sim-elbv2-load-balancer.js";
import type { SimElbV2Stores } from "./sim-elbv2-stores.js";
import type { SimElbV2TargetGroup } from "./target-group/sim-elbv2-target-group.js";

/**
 * The simulator's own accessors on one simulated ELBv2 scope.
 *
 * They are for tests seeding or inspecting state, and for the serving layer,
 * and they go through no Command and no authorization. The facade extends this
 * with a method per Command.
 */
export abstract class SimElbV2Lookup {
  protected readonly stores: SimElbV2Stores;

  protected constructor(stores: SimElbV2Stores) {
    this.stores = stores;
  }

  /**
   * Find a load balancer by name.
   */
  findLoadBalancerByName(name: string): SimElbV2LoadBalancer | undefined {
    return this.stores.loadBalancers.findByName(name);
  }

  /**
   * Find the load balancer answering on a DNS name.
   *
   * This is what a request reaching a load balancer starts from, since the DNS
   * name is the only thing it carries that names one.
   */
  findLoadBalancerByDnsName(dnsName: string): SimElbV2LoadBalancer | undefined {
    return this.stores.loadBalancers.findByDnsName(dnsName);
  }

  /**
   * Find the listener answering on one port of a load balancer.
   */
  findListenerOnPort(
    loadBalancerArn: string,
    port: number,
  ): SimElbV2Listener | undefined {
    return this.stores.listeners.findOnPort(loadBalancerArn, port);
  }

  /**
   * The rules on one listener, in the order that listener evaluates them.
   *
   * This is what a request arriving at a listener is matched against, before
   * it falls through to the listener's own default action.
   */
  findRulesForListener(listenerArn: string): readonly SimElbV2ListenerRule[] {
    return this.stores.rules.forListener(listenerArn);
  }

  /**
   * Find a target group by ARN.
   */
  findTargetGroupByArn(arn: string): SimElbV2TargetGroup | undefined {
    return this.stores.targetGroups.findByArn(arn);
  }
}
