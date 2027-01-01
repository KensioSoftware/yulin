import {
  CreateServiceCommand,
  RunTaskCommand,
  type RunTaskCommandInput,
} from "@aws-sdk/client-ecs";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import {
  SimEcsClientException,
  SimEcsInvalidParameterException,
} from "../error/sim-ecs.error.js";
import {
  simEcsFargateSettings,
  simEcsRegisteredTaskDefinitionFactory,
} from "../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Launching simulated ECS tasks", () => {
  const networkConfiguration = {
    awsvpcConfiguration: { subnets: ["subnet-1"] },
  };

  /**
   * A cluster, a task definition `fargate` can run and one it cannot.
   */
  async function givenBothDefinitions(): Promise<SimAws> {
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make(
      { family: "fargate", settings: simEcsFargateSettings },
      simAws,
    );
    await simEcsRegisteredTaskDefinitionFactory.make(
      { family: "bridge" },
      simAws,
    );

    return simAws;
  }

  it("reports how a task was launched", async () => {
    // Given a task definition that can run on Fargate.
    const simAws = await givenBothDefinitions();

    // When a task is run the way a Fargate caller runs one.
    const run = await simAws.ecs().runTask(
      new RunTaskCommand({
        taskDefinition: "fargate",
        launchType: "FARGATE",
        platformVersion: "1.4.0",
        enableExecuteCommand: true,
        networkConfiguration,
      }),
    );

    // Then the task says so.
    const task = run.tasks?.[0];

    assertIdentical(task?.launchType, "FARGATE");
    assertIdentical(task.platformVersion, "1.4.0");
    assertTrue(task.enableExecuteCommand);
    await simAws.backgroundTasksComplete();
  });

  it("puts a task on the provider its strategy starts with", async () => {
    // Given a strategy whose base goes to one provider and weight to another.
    const simAws = await givenBothDefinitions();

    // When a task is run with it.
    const run = await simAws.ecs().runTask(
      new RunTaskCommand({
        taskDefinition: "fargate",
        networkConfiguration,
        capacityProviderStrategy: [
          { capacityProvider: "FARGATE_SPOT", weight: 4 },
          { capacityProvider: "FARGATE", weight: 1, base: 1 },
        ],
      }),
    );

    // Then the first task is on the one with the base.
    assertIdentical(run.tasks?.[0]?.capacityProviderName, "FARGATE");
    assertIdentical(run.tasks[0].launchType, "FARGATE");
    await simAws.backgroundTasksComplete();
  });

  it("holds the settings a service was created with", async () => {
    // Given a task definition that can run on Fargate.
    const simAws = await givenBothDefinitions();

    // When a service is created from it.
    const created = await simAws.ecs().createService(
      new CreateServiceCommand({
        serviceName: "checkout",
        taskDefinition: "fargate",
        desiredCount: 1,
        launchType: "FARGATE",
        networkConfiguration,
      }),
    );

    // Then the service and its deployment both report the network.
    assertObjectEquals(
      created.service?.networkConfiguration,
      networkConfiguration,
    );
    assertObjectEquals(
      created.service.deployments?.[0]?.networkConfiguration,
      networkConfiguration,
    );
    await simAws.backgroundTasksComplete();
  });

  it.each<[string, Partial<RunTaskCommandInput>, string]>([
    [
      "an awsvpc task with no network",
      { taskDefinition: "fargate", launchType: "FARGATE" },
      "Network Configuration must be provided",
    ],
    [
      "a network for a task on another network mode",
      { taskDefinition: "bridge", networkConfiguration },
      "Network Configuration is not valid",
    ],
    [
      "Fargate for a definition it cannot run",
      { taskDefinition: "bridge", launchType: "FARGATE" },
      "does not support launch_type FARGATE",
    ],
    [
      "a launch type and a capacity provider strategy together",
      {
        launchType: "FARGATE",
        capacityProviderStrategy: [{ capacityProvider: "FARGATE_SPOT" }],
      },
      "Specifying both a launch type and capacity provider strategy",
    ],
    [
      "a network with no subnets",
      { networkConfiguration: { awsvpcConfiguration: { subnets: [] } } },
      "subnets",
    ],
    [
      "more security groups than a task takes",
      {
        networkConfiguration: {
          awsvpcConfiguration: {
            subnets: ["subnet-1"],
            securityGroups: ["1", "2", "3", "4", "5", "6"],
          },
        },
      },
      "at most 5 security groups",
    ],
    [
      "a public IP setting that is not one",
      {
        networkConfiguration: {
          awsvpcConfiguration: {
            subnets: ["subnet-1"],
            assignPublicIp: "YES" as "ENABLED",
          },
        },
      },
      "assignPublicIp is ENABLED or DISABLED",
    ],
    [
      "a platform version away from Fargate",
      {
        taskDefinition: "bridge",
        launchType: "EC2",
        platformVersion: "1.4.0",
      },
      "platformVersion is for tasks on Fargate",
    ],
    [
      "providers that all have no weight",
      {
        capacityProviderStrategy: [
          { capacityProvider: "FARGATE" },
          { capacityProvider: "FARGATE_SPOT" },
        ],
      },
      "weight greater than zero",
    ],
    [
      "two providers with a base",
      {
        capacityProviderStrategy: [
          { capacityProvider: "FARGATE", base: 1, weight: 1 },
          { capacityProvider: "FARGATE_SPOT", base: 1 },
        ],
      },
      "Only one capacity provider",
    ],
    [
      "a weight below zero",
      {
        capacityProviderStrategy: [{ capacityProvider: "FARGATE", weight: -1 }],
      },
      "weight of a capacity provider is a whole number from 0 to 1000",
    ],
    [
      "a base past the most there is",
      {
        capacityProviderStrategy: [
          { capacityProvider: "FARGATE", base: 100_001 },
        ],
      },
      "base of a capacity provider is a whole number from 0 to 100000",
    ],
    [
      "more providers than a strategy takes",
      {
        capacityProviderStrategy: Array.from({ length: 21 }, (_, index) => ({
          capacityProvider: `provider-${String(index)}`,
          weight: 1,
        })),
      },
      "at most 20 capacity providers",
    ],
  ])("refuses %s", async (_name, input, message) => {
    // Given a definition Fargate can run and one it cannot.
    const simAws = await givenBothDefinitions();

    // When a task is run with settings that contradict each other.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .ecs()
          .runTask(new RunTaskCommand({ taskDefinition: "fargate", ...input })),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, message);
  });

  it("refuses a strategy item naming no provider", async () => {
    // Given a definition Fargate can run.
    const simAws = await givenBothDefinitions();

    // When a task is run with a strategy that says only how much.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().runTask({
          input: {
            taskDefinition: "fargate",
            networkConfiguration,
            capacityProviderStrategy: [{ weight: 1 }],
          },
        }),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsClientException);
    assertStringIncludes(error.message, "capacityProvider");
  });
});
