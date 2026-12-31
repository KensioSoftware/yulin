import {
  CreateServiceCommand,
  DeleteServiceCommand,
  ListServicesCommand,
  type ListServicesCommandInput,
} from "@aws-sdk/client-ecs";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsClusterNotFoundException } from "../../error/sim-ecs.error.js";
import { simEcsServiceFactory } from "../../service/sim-ecs-service.factory.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("ECS ListServicesCommand", () => {
  /**
   * A cluster running services of these names.
   */
  async function givenServices(names: readonly string[]): Promise<SimAws> {
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

    for (const serviceName of names) {
      // oxlint-disable-next-line no-await-in-loop -- listed in creation order
      await simEcsServiceFactory.make({ serviceName, desiredCount: 0 }, simAws);
    }

    return simAws;
  }

  it("lists ten services to a page unless asked for more", async () => {
    // Given a cluster with twelve services.
    const simAws = await givenServices(
      Array.from({ length: 12 }, (_, index) => `service-${String(index)}`),
    );

    // When they are listed a page at a time.
    const first = await simAws.ecs().listServices(new ListServicesCommand({}));
    assertNonNullable(first.nextToken);
    const second = await simAws
      .ecs()
      .listServices(new ListServicesCommand({ nextToken: first.nextToken }));

    // Then the first page has ten and the second has the rest.
    assertArrayLength(first.serviceArns, 10);
    assertArrayLength(second.serviceArns, 2);
    assertUndefined(second.nextToken);
  });

  it("leaves out the services of other clusters and deleted ones", async () => {
    // Given a cluster with two services, one of them deleted since.
    const simAws = await givenServices(["checkout", "worker"]);
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({ clusterName: "billing" }, simAws);
    await ecs.deleteService(new DeleteServiceCommand({ service: "worker" }));

    // When the services of each cluster are listed.
    const here = await ecs.listServices(new ListServicesCommand({}));
    const there = await ecs.listServices(
      new ListServicesCommand({ cluster: "billing" }),
    );

    // Then only the one still active is there.
    assertObjectEquals(here.serviceArns, [ecs.service("checkout").serviceArn]);
    assertArrayEmpty(there.serviceArns);
  });

  it.each<[ListServicesCommandInput, number]>([
    [{ launchType: "EC2" }, 1],
    [{ launchType: "FARGATE" }, 0],
    [{ schedulingStrategy: "REPLICA" }, 2],
    [{ schedulingStrategy: "DAEMON" }, 0],
  ])("filters by %o", async (input, count) => {
    // Given a service with a launch type and one without.
    const simAws = await givenServices(["checkout"]);
    await simAws.ecs().createService(
      new CreateServiceCommand({
        serviceName: "worker",
        taskDefinition: "checkout",
        desiredCount: 0,
        launchType: "EC2",
      }),
    );

    // When the services are listed by the filter.
    const listed = await simAws
      .ecs()
      .listServices(new ListServicesCommand(input));

    // Then only the ones it matches are there.
    assertArrayLength(listed.serviceArns, count);
  });

  it("refuses a cluster that is not there", async () => {
    // Given simulated ECS with no clusters.
    const simEcs = new SimAws().ecs();

    // When the services of one are listed.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simEcs.listServices(new ListServicesCommand({ cluster: "no" })),
    );

    // Then it is reported as ECS reports it.
    assertInstanceOf(error, SimEcsClusterNotFoundException);
  });
});
