import {
  DeleteClusterCommand,
  DeleteServiceCommand,
  DescribeClustersCommand,
  RunTaskCommand,
} from "@aws-sdk/client-ecs";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectMatches,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import {
  SimEcsClusterContainsServicesException,
  SimEcsClusterContainsTasksException,
} from "../error/sim-ecs.error.js";
import { simEcsServiceFactory } from "../service/sim-ecs-service.factory.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../task-definition/sim-ecs-registered-task-definition.factory.js";
import { simEcsClusterFactory } from "./sim-ecs-cluster.factory.js";

describe("What a simulated ECS cluster is running", () => {
  it("counts the services and tasks of a cluster", async () => {
    // Given a service keeping two tasks running, and a task just started.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    await simEcsServiceFactory.make({ desiredCount: 2 }, simAws);
    await simAws.backgroundTasksComplete();
    await ecs.runTask(new RunTaskCommand({ taskDefinition: "checkout" }));

    // When the cluster is described.
    const described = await ecs.describeClusters(
      new DescribeClustersCommand({ clusters: ["default"] }),
    );

    // Then it counts each of them where it has got to.
    assertObjectMatches(described.clusters?.[0] ?? {}, {
      activeServicesCount: 1,
      runningTasksCount: 2,
      pendingTasksCount: 1,
    });
    await simAws.backgroundTasksComplete();
  });

  it("refuses to delete a cluster that has a service", async () => {
    // Given a cluster whose service is running nothing.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    await simEcsServiceFactory.make({ desiredCount: 0 }, simAws);

    // When the cluster is deleted before its service and then after it.
    const deletion = new DeleteClusterCommand({ cluster: "default" });
    const error = await assertThrowsErrorAsync(
      async () => await ecs.deleteCluster(deletion),
    );
    await ecs.deleteService(new DeleteServiceCommand({ service: "checkout" }));
    const deleted = await ecs.deleteCluster(deletion);

    // Then it was the service that held it.
    assertInstanceOf(error, SimEcsClusterContainsServicesException);
    assertIdentical(deleted.cluster?.status, "INACTIVE");
  });

  it("refuses to delete a cluster until its tasks have stopped", async () => {
    // Given a cluster with a task that has not run yet.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    await ecs.runTask(new RunTaskCommand({ taskDefinition: "checkout" }));

    // When the cluster is deleted before the task stops and then after.
    const deletion = new DeleteClusterCommand({ cluster: "default" });
    const error = await assertThrowsErrorAsync(
      async () => await ecs.deleteCluster(deletion),
    );
    await simAws.backgroundTasksComplete();
    const deleted = await ecs.deleteCluster(deletion);

    // Then it was the task that held it.
    assertInstanceOf(error, SimEcsClusterContainsTasksException);
    assertIdentical(deleted.cluster?.status, "INACTIVE");
  });
});
