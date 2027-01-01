import {
  CreateServiceCommand,
  RunTaskCommand,
  UpdateServiceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Propagating tags to simulated ECS tasks", () => {
  /**
   * A cluster, and a task definition tagged with a team and a tier.
   */
  async function givenATaggedDefinition(): Promise<SimAws> {
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make(
      {
        tags: [
          { key: "team", value: "platform" },
          { key: "tier", value: "web" },
        ],
      },
      simAws,
    );

    return simAws;
  }

  it("gives a task its definition's tags, under the request's own", async () => {
    // Given a tagged task definition.
    const simAws = await givenATaggedDefinition();

    // When a task is run propagating them, with one of its own.
    const run = await simAws.ecs().runTask(
      new RunTaskCommand({
        taskDefinition: "checkout",
        propagateTags: "TASK_DEFINITION",
        enableECSManagedTags: true,
        tags: [{ key: "team", value: "orders" }],
      }),
    );

    // Then the task has all of them, and the request's value for the key
    // that was in both.
    assertObjectEquals(run.tasks?.[0]?.tags, [
      { key: "team", value: "orders" },
      { key: "tier", value: "web" },
      { key: "aws:ecs:clusterName", value: "default" },
    ]);
    await simAws.backgroundTasksComplete();
  });

  it("gives a service's tasks the tags of the service", async () => {
    // Given a service that propagates its own tags.
    const simAws = await givenATaggedDefinition();
    const ecs = simAws.ecs();
    await ecs.createService(
      new CreateServiceCommand({
        serviceName: "checkout",
        taskDefinition: "checkout",
        desiredCount: 1,
        propagateTags: "SERVICE",
        enableECSManagedTags: true,
        tags: [{ key: "team", value: "orders" }],
      }),
    );
    await simAws.backgroundTasksComplete();
    const service = ecs.service("checkout");
    const [first] = service.tasks.running();

    // When it is changed to propagate from the task definition, and scaled.
    await ecs.updateService(
      new UpdateServiceCommand({
        service: "checkout",
        desiredCount: 2,
        propagateTags: "TASK_DEFINITION",
        enableECSManagedTags: false,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the running task keeps the tags it started with, and the new one
    // has the others.
    assertObjectEquals(first?.tags.toRecord(), {
      team: "orders",
      "aws:ecs:clusterName": "default",
      "aws:ecs:serviceName": "checkout",
    });
    assertObjectEquals(service.tasks.running()[1]?.tags.toRecord(), {
      team: "platform",
      tier: "web",
    });
  });

  it("refuses to propagate from a service there is not", async () => {
    // Given a tagged task definition.
    const simAws = await givenATaggedDefinition();

    // When a task is run propagating the tags of a service.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().runTask(
          new RunTaskCommand({
            taskDefinition: "checkout",
            propagateTags: "SERVICE",
          }),
        ),
    );

    // Then the request is refused, since no service is running it.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, "propagateTags SERVICE");
  });
});
