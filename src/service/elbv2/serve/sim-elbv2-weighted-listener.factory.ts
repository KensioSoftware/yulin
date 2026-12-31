import { AsyncMappedFactory } from "@kensio/part-factory";

import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimElbV2TargetGroupStickinessConfig } from "../command/sim-elbv2-shared.command.js";
import type { SimElbV2LoadBalancer } from "../load-balancer/sim-elbv2-load-balancer.js";
import { createFixtureLoadBalancer } from "../sim-elbv2.fixture.js";
import { simElbV2ServingTargetGroupFactory } from "./sim-elbv2-serving-target-group.factory.js";

/**
 * What a test asks for when it wants requests shared between two versions of
 * a service.
 */
export interface SimElbV2WeightedListenerInput {
  readonly blueWeight: number;
  readonly greenWeight: number;
  readonly stickiness: SimElbV2TargetGroupStickinessConfig;
}

/**
 * Creates a load balancer on port 80 sharing its requests between two target
 * groups, `blue-tg` and `green-tg`, whose functions answer `blue` and `green`.
 */
export const simElbV2WeightedListenerFactory = new AsyncMappedFactory<
  SimElbV2WeightedListenerInput,
  SimElbV2LoadBalancer,
  SimAws
>(
  () => ({
    blueWeight: 50,
    greenWeight: 50,
    stickiness: { Enabled: false },
  }),
  async (input, simAws) => {
    const elbV2 = simAws.elbV2();
    const blue = await simElbV2ServingTargetGroupFactory.make(
      { name: "blue", handler: () => ({ statusCode: 200, body: "blue" }) },
      simAws,
    );
    const green = await simElbV2ServingTargetGroupFactory.make(
      { name: "green", handler: () => ({ statusCode: 200, body: "green" }) },
      simAws,
    );

    await elbV2.createListener({
      input: {
        LoadBalancerArn: await createFixtureLoadBalancer(elbV2),
        Protocol: "HTTP",
        Port: 80,
        DefaultActions: [
          {
            Type: "forward",
            ForwardConfig: {
              TargetGroups: [
                { TargetGroupArn: blue.arn, Weight: input.blueWeight },
                { TargetGroupArn: green.arn, Weight: input.greenWeight },
              ],
              TargetGroupStickinessConfig: input.stickiness,
            },
          },
        ],
      },
    });

    const loadBalancer = elbV2.findLoadBalancerByName("shop-alb");
    assertDefined(loadBalancer, "Simulated ELBv2 holds no shop-alb");

    return loadBalancer;
  },
);
