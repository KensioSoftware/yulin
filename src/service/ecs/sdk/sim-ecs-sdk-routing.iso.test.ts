import {
  CreateClusterCommand,
  CreateServiceCommand,
  DeleteClusterCommand,
  DeleteServiceCommand,
  DeregisterTaskDefinitionCommand,
  DescribeClustersCommand,
  DescribeServicesCommand,
  DescribeTaskDefinitionCommand,
  DescribeTasksCommand,
  ECSClient,
  ListClustersCommand,
  ListServicesCommand,
  ListTagsForResourceCommand,
  ListTaskDefinitionFamiliesCommand,
  ListTaskDefinitionsCommand,
  ListTasksCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
  StopTaskCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateServiceCommand,
  waitUntilServicesStable,
} from "@aws-sdk/client-ecs";
import {
  assertArrayIncludesAll,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimSdk } from "../../../sdk/index.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import { simEcsServiceFactory } from "../service/sim-ecs-service.factory.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../task-definition/sim-ecs-registered-task-definition.factory.js";
import { SimEcs } from "../sim-ecs.js";

describe("ECS SDK interception", () => {
  it("routes an intercepted ECSClient to simulated ECS", async () => {
    // Given an intercepted ECS SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);

    const ecs = new ECSClient({ region: "eu-west-2" });

    // When ordinary SDK code registers and describes a task definition.
    await ecs.send(
      new RegisterTaskDefinitionCommand({
        family: "checkout",
        containerDefinitions: [{ name: "app", image: "checkout:1" }],
      }),
    );
    const described = await ecs.send(
      new DescribeTaskDefinitionCommand({ taskDefinition: "checkout" }),
    );

    // Then the simulated revision answers, with nothing touching the network.
    assertIdentical(described.taskDefinition?.revision, 1);
    assertIdentical(
      described.taskDefinition.containerDefinitions?.[0]?.image,
      "checkout:1",
    );
  });

  it("routes an intercepted cluster command to simulated ECS", async () => {
    // Given an intercepted ECS SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);

    const ecs = new ECSClient({ region: "eu-west-2" });

    // When ordinary SDK code creates a cluster and lists the clusters.
    await ecs.send(new CreateClusterCommand({ clusterName: "services" }));
    const listed = await ecs.send(new ListClustersCommand({}));

    // Then the simulated cluster is the one listed.
    assertArrayLength(listed.clusterArns, 1);
    assertIdentical(
      listed.clusterArns[0],
      `arn:aws:ecs:eu-west-2:${simSdk.simAws.defaultAccountId}:cluster/services`,
    );
  });

  it("routes every operation this service simulates", async () => {
    // Given an intercepted ECS SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);

    const ecs = new ECSClient({ region: "eu-west-2" });
    await ecs.send(new CreateClusterCommand({ clusterName: "services" }));
    await ecs.send(
      new RegisterTaskDefinitionCommand({
        family: "checkout",
        containerDefinitions: [{ name: "app", image: "checkout:1" }],
      }),
    );

    // When each remaining operation is sent through the client.
    const clusters = await ecs.send(
      new DescribeClustersCommand({ clusters: ["services"] }),
    );
    const families = await ecs.send(new ListTaskDefinitionFamiliesCommand({}));
    const revisions = await ecs.send(new ListTaskDefinitionsCommand({}));
    const deregistered = await ecs.send(
      new DeregisterTaskDefinitionCommand({ taskDefinition: "checkout:1" }),
    );
    const deleted = await ecs.send(
      new DeleteClusterCommand({ cluster: "services" }),
    );

    // Then each one is answered by the simulation.
    assertArrayLength(clusters.clusters, 1);
    assertArrayLength(families.families, 1);
    assertArrayLength(revisions.taskDefinitionArns, 1);
    assertIdentical(deregistered.taskDefinition?.status, "INACTIVE");
    assertIdentical(deleted.cluster?.status, "INACTIVE");
  });

  it("routes the task operations to simulated ECS", async () => {
    // Given an intercepted ECS SDK client with a cluster and a definition.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);

    const ecs = new ECSClient({ region: "eu-west-2" });
    await ecs.send(new CreateClusterCommand({ clusterName: "services" }));
    await ecs.send(
      new RegisterTaskDefinitionCommand({
        family: "checkout",
        containerDefinitions: [{ name: "app", image: "checkout:1" }],
      }),
    );

    // When ordinary SDK code runs a task and asks about it.
    const run = await ecs.send(
      new RunTaskCommand({ cluster: "services", taskDefinition: "checkout" }),
    );
    const taskArn = run.tasks?.[0]?.taskArn ?? "";
    const listed = await ecs.send(
      new ListTasksCommand({ cluster: "services" }),
    );
    const stopped = await ecs.send(
      new StopTaskCommand({ cluster: "services", task: taskArn }),
    );
    const described = await ecs.send(
      new DescribeTasksCommand({ cluster: "services", tasks: [taskArn] }),
    );

    // Then each one is answered by the simulation.
    assertArrayLength(listed.taskArns, 1);
    assertIdentical(stopped.task?.desiredStatus, "STOPPED");
    assertIdentical(described.tasks?.[0]?.taskArn, taskArn);

    await simSdk.simAws.backgroundTasksComplete();
  });

  it("routes the service operations to simulated ECS", async () => {
    // Given an intercepted ECS SDK client with a cluster and a definition.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);

    const ecs = new ECSClient({ region: "eu-west-2" });
    await ecs.send(new CreateClusterCommand({ clusterName: "services" }));
    await ecs.send(
      new RegisterTaskDefinitionCommand({
        family: "checkout",
        containerDefinitions: [{ name: "app", image: "checkout:1" }],
      }),
    );

    // When ordinary SDK code creates a service, scales it and deletes it.
    const created = await ecs.send(
      new CreateServiceCommand({
        cluster: "services",
        serviceName: "checkout",
        taskDefinition: "checkout",
        desiredCount: 1,
      }),
    );
    const updated = await ecs.send(
      new UpdateServiceCommand({
        cluster: "services",
        service: "checkout",
        desiredCount: 2,
      }),
    );
    await simSdk.simAws.backgroundTasksComplete();

    const described = await ecs.send(
      new DescribeServicesCommand({
        cluster: "services",
        services: ["checkout"],
      }),
    );
    const deleted = await ecs.send(
      new DeleteServiceCommand({
        cluster: "services",
        service: "checkout",
        force: true,
      }),
    );

    // Then each one is answered by the simulation.
    assertIdentical(created.service?.desiredCount, 1);
    assertIdentical(updated.service?.desiredCount, 2);
    assertIdentical(described.services?.[0]?.runningCount, 2);
    assertIdentical(deleted.service?.status, "INACTIVE");
  });

  it("routes intercepted tagging commands to simulated ECS", async () => {
    // Given an intercepted ECS SDK client and a cluster running a service.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);
    await simEcsClusterFactory.make({}, simSdk.simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simSdk.simAws);
    await simEcsServiceFactory.make({}, simSdk.simAws);

    const ecs = new ECSClient({});

    // When ordinary SDK code finds the service, and tags and untags it.
    const services = await ecs.send(new ListServicesCommand({}));
    const resourceArn = services.serviceArns?.[0] ?? "";
    await ecs.send(
      new TagResourceCommand({
        resourceArn,
        tags: [
          { key: "team", value: "payments" },
          { key: "stage", value: "test" },
        ],
      }),
    );
    await ecs.send(
      new UntagResourceCommand({ resourceArn, tagKeys: ["stage"] }),
    );
    const listed = await ecs.send(
      new ListTagsForResourceCommand({ resourceArn }),
    );

    // Then the tag that was left is the one it reports.
    assertObjectEquals(listed.tags, [{ key: "team", value: "payments" }]);
  });

  it("waits for a service to settle with the SDK's own waiter", async () => {
    // Given an intercepted ECS SDK client and a service just created.
    using simSdk = new SimSdk();
    simSdk.intercept(ECSClient);
    await simEcsClusterFactory.make({}, simSdk.simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simSdk.simAws);
    await simEcsServiceFactory.make({ desiredCount: 2 }, simSdk.simAws);
    await simSdk.simAws.backgroundTasksComplete();

    // When ordinary SDK code waits for it to be stable.
    const waited = await waitUntilServicesStable(
      { client: new ECSClient({}), maxWaitTime: 20 },
      { services: ["checkout"] },
    );

    // Then it is, since its one deployment is running every task it wants.
    assertIdentical(waited.state, "SUCCESS");
  });

  it("supports every ECS operation this service simulates", () => {
    // Given simulated ECS.
    const simEcs = new SimEcs();

    // When its SDK Command router is asked what it handles.
    const supported = simEcs.sdkCommandRouter().supportedCommandNames();

    // Then every simulated operation is routable from an SDK client.
    assertArrayIncludesAll(supported, [
      CreateClusterCommand.name,
      DescribeClustersCommand.name,
      DeleteClusterCommand.name,
      ListClustersCommand.name,
      RegisterTaskDefinitionCommand.name,
      DeregisterTaskDefinitionCommand.name,
      DescribeTaskDefinitionCommand.name,
      ListTaskDefinitionsCommand.name,
      ListTaskDefinitionFamiliesCommand.name,
      RunTaskCommand.name,
      DescribeTasksCommand.name,
      ListTasksCommand.name,
      StopTaskCommand.name,
      CreateServiceCommand.name,
      UpdateServiceCommand.name,
      DescribeServicesCommand.name,
      DeleteServiceCommand.name,
      ListServicesCommand.name,
      TagResourceCommand.name,
      UntagResourceCommand.name,
      ListTagsForResourceCommand.name,
    ]);
  });

  it("has no route for an operation it does not simulate", () => {
    // Given simulated ECS.
    const simEcs = new SimEcs();

    // When a command it does not handle is looked up.
    const route = simEcs.sdkCommandRouter().route("StartTaskCommand");

    // Then there is no route for it, so interception reports it as
    // unsupported rather than answering with nothing.
    assertUndefined(route);
  });
});
