import type { SimAwsServiceTarget } from "../../../serve/controller/sim-service-controller.js";
import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimEcsContainerServer } from "../../ecs/service/serve/sim-ecs-container-server.js";
import type { SimLambdaFunctionTarget } from "../../lambda/function/version/sim-lambda-function-target.js";
import type { SimElbV2LoadBalancer } from "../load-balancer/sim-elbv2-load-balancer.js";
import type { SimElbV2Registry } from "../registry/sim-elbv2-registry.js";
import type { SimElbV2 } from "../sim-elbv2.js";
import { SimElbV2TargetFunctions } from "../target-group/sim-elbv2-target-functions.js";
import type { SimElbV2TargetGroup } from "../target-group/sim-elbv2-target-group.js";

interface SimElbV2RouterProperties {
  /**
   * The simulation to route within. Required, because a router with a
   * simulation of its own would find no load balancer anything created.
   */
  readonly simAws: SimAws;
}

/**
 * A load balancer a request reached, and the scope it lives in.
 */
export interface SimElbV2LoadBalancerRoute {
  readonly loadBalancer: SimElbV2LoadBalancer;
  readonly elbV2: SimElbV2;
}

/**
 * A function a target group invokes: the resource the target names, and the
 * version of the function that runs.
 */
export type SimElbV2FunctionTarget = SimLambdaFunctionTarget;

/**
 * Routes a request to the load balancer behind its host name, and a target
 * group to the function or container behind that.
 *
 * A host name names nothing but itself, while simulated ELBv2 state is per
 * Account and Region, and the registry is the hop between the two. What a
 * target group holds is not a second hop: real ELB requires a Lambda target to
 * be in the same Account and Region as its target group, and simulated ECS
 * refuses a service a target group outside its own, so the target group's own
 * scope is the only one either is looked for in.
 */
export class SimElbV2Router {
  /**
   * The simulation this router routes within.
   *
   * Exposed so collaborators needing the same simulation, such as the clock
   * stamping invocation events, take it from here rather than being given a
   * second SimAws that could be a different one.
   */
  public readonly simAws: SimAws;

  private readonly registry: SimElbV2Registry;

  constructor(properties: SimElbV2RouterProperties) {
    this.simAws = properties.simAws;
    this.registry = this.simAws.serviceFactory.registries.elbV2;
  }

  /**
   * Find the load balancer a request target addresses.
   */
  route(target: SimAwsServiceTarget): SimElbV2LoadBalancerRoute | undefined {
    const scope = this.registry.scopeForDnsName(target.resourceName);

    if (scope === undefined) {
      return undefined;
    }

    const elbV2 = this.simAws
      .accountRegionScope(scope.accountId, scope.regionName)
      .elbV2();
    const loadBalancer = elbV2.findLoadBalancerByDnsName(target.resourceName);

    // A registered DNS name is one that scope's own store holds, because the
    // store is what registers and deregisters it.
    assertDefined(
      loadBalancer,
      `${scope.accountId} in ${scope.regionName} is registered for the load ` +
        `balancer DNS name ${target.resourceName} and does not hold it`,
    );

    return { loadBalancer, elbV2 };
  }

  /**
   * Find the function a target group may invoke.
   *
   * Registering a function already checked that it was there and that it
   * granted the invoke action. Both can have changed since, and either one
   * leaves the load balancer with nothing it can invoke.
   */
  functionFor(
    targetGroup: SimElbV2TargetGroup,
  ): SimElbV2FunctionTarget | undefined {
    const registered = targetGroup.registeredTargets[0];

    // A group with nothing in it never gets here: that is the 503 the load
    // balancer answers before it looks for a function.
    assertDefined(
      registered,
      `Target group ${targetGroup.name} has no registered target`,
    );

    const { accountId, regionName } = targetGroup.accountRegionScope;
    const functions = new SimElbV2TargetFunctions(
      this.simAws.accountRegionScope(accountId, regionName),
    );
    const target = functions.find(registered.id);

    if (target === undefined || !functions.mayInvoke(target, targetGroup.arn)) {
      return undefined;
    }

    return target;
  }

  /**
   * Find the container of a simulated ECS service that answers for a target
   * group.
   *
   * Which service that is, and which of its containers, is simulated ECS's
   * question rather than this one's: a service is what registered into the
   * group, and what is bound to its containers is what decides whether any of
   * them can answer.
   */
  containerFor(
    targetGroup: SimElbV2TargetGroup,
  ): SimEcsContainerServer | undefined {
    const { accountId, regionName } = targetGroup.accountRegionScope;

    return this.simAws
      .accountRegionScope(accountId, regionName)
      .ecs()
      .servingContainer(targetGroup.arn);
  }
}
