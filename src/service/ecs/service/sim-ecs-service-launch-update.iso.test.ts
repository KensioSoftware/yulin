import {
  CreateServiceCommand,
  DescribeServicesCommand,
  UpdateServiceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import {
  simEcsFargateSettings,
  simEcsRegisteredTaskDefinitionFactory,
} from "../task-definition/sim-ecs-registered-task-definition.factory.js";
import type { SimEcsServiceDetail } from "./sim-ecs-service-detail.js";

describe("Updating how a simulated ECS service launches its tasks", () => {
  /**
   * A service created with the Fargate launch type.
   */
  async function givenAFargateService(): Promise<SimAws> {
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make(
      { settings: simEcsFargateSettings },
      simAws,
    );
    await simAws.ecs().createService(
      new CreateServiceCommand({
        serviceName: "checkout",
        taskDefinition: "checkout",
        desiredCount: 0,
        launchType: "FARGATE",
        networkConfiguration: {
          awsvpcConfiguration: { subnets: ["subnet-1"] },
        },
      }),
    );

    return simAws;
  }

  async function described(simAws: SimAws): Promise<SimEcsServiceDetail> {
    const { services } = await simAws
      .ecs()
      .describeServices(
        new DescribeServicesCommand({ services: ["checkout"] }),
      );

    const service = services?.[0];
    assertNonNullable(service);

    return service;
  }

  it("goes back to its launch type when its strategy is emptied", async () => {
    // Given a service created with a launch type and moved onto a strategy.
    const simAws = await givenAFargateService();
    await simAws.ecs().updateService(
      new UpdateServiceCommand({
        service: "checkout",
        capacityProviderStrategy: [
          { capacityProvider: "FARGATE_SPOT", weight: 1 },
        ],
      }),
    );
    const onStrategy = await described(simAws);

    // When the strategy is taken off it.
    await simAws.ecs().updateService(
      new UpdateServiceCommand({
        service: "checkout",
        capacityProviderStrategy: [],
      }),
    );

    // Then it reports the launch type again, which it did not in between.
    assertUndefined(onStrategy.launchType);
    const { launchType } = await described(simAws);
    assertIdentical(launchType, "FARGATE");
  });

  it("keeps its launch settings when the update is refused", async () => {
    // Given a service.
    const simAws = await givenAFargateService();
    const before = await described(simAws);

    // When an update has a platform version and a tag source that is not one.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().updateService({
          input: {
            service: "checkout",
            platformVersion: "1.4.0",
            propagateTags: "EVERYTHING",
          },
        }),
    );

    // Then the service is as it was.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertObjectEquals(await described(simAws), before);
  });
});
