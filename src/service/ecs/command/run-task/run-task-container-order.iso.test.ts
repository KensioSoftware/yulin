import {
  type ContainerDefinition,
  DescribeTasksCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
  StopTaskCommand,
} from "@aws-sdk/client-ecs";
import {
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import type { SimEcsTaskDetail } from "../../task/sim-ecs-task-detail.js";

describe("Ordering the containers of a simulated ECS task", () => {
  /**
   * Run one task of these containers, and say what it did.
   *
   * Every container is bound to a handler that notes its own name, except the
   * ones in `unbound`. The ones in `failing` throw as well.
   */
  async function ranTask(
    containers: readonly ContainerDefinition[],
    handlers: {
      readonly unbound?: readonly string[];
      readonly failing?: readonly string[];
    } = {},
  ): Promise<{ readonly ran: string[]; readonly task: SimEcsTaskDetail }> {
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const ran: string[] = [];
    await simEcsClusterFactory.make({}, simAws);

    for (const { name = "" } of containers) {
      if (handlers.unbound?.includes(name) !== true) {
        ecs.bindContainer({
          family: "orders",
          containerName: name,
          run: () => {
            ran.push(name);

            if (handlers.failing?.includes(name) === true) {
              throw new Error(`${name} failed`);
            }
          },
        });
      }
    }

    await ecs.registerTaskDefinition(
      new RegisterTaskDefinitionCommand({
        family: "orders",
        containerDefinitions: [...containers],
      }),
    );
    const run = await ecs.runTask(
      new RunTaskCommand({ taskDefinition: "orders" }),
    );
    await simAws.backgroundTasksComplete();

    const described = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [run.tasks?.[0]?.taskArn ?? ""] }),
    );
    const task = described.tasks?.[0];
    assertNonNullable(task);

    return { ran, task };
  }

  it("runs a container after the one it depends on", async () => {
    // Given an application declared before the migration it waits for.
    const { ran, task } = await ranTask([
      {
        name: "app",
        image: "orders:1",
        dependsOn: [{ containerName: "migrate", condition: "SUCCESS" }],
      },
      { name: "migrate", image: "orders:1", essential: false },
    ]);

    // Then the migration ran first, and the task ran to its end.
    assertObjectEquals(ran, ["migrate", "app"]);
    assertIdentical(task.stopCode, "EssentialContainerExited");
  });

  it("starts nothing after a dependency that failed", async () => {
    // Given an application waiting for a migration that throws.
    const { ran, task } = await ranTask(
      [
        {
          name: "app",
          image: "orders:1",
          dependsOn: [{ containerName: "migrate", condition: "SUCCESS" }],
        },
        { name: "migrate", image: "orders:1", essential: false },
      ],
      { failing: ["migrate"] },
    );

    // Then the application never started, and says what it was waiting for.
    assertObjectEquals(ran, ["migrate"]);
    assertIdentical(task.stopCode, "TaskFailedToStart");
    assertStringIncludes(task.stoppedReason, "app");
    assertUndefined(task.containers?.[0]?.exitCode);
    assertStringIncludes(task.containers?.[0]?.reason, "migrate");
  });

  it("runs on past a failed container that is not essential", async () => {
    // Given an optional container that throws beside an application waiting
    // only for it to finish.
    const { ran, task } = await ranTask(
      [
        {
          name: "app",
          image: "orders:1",
          dependsOn: [{ containerName: "warm-up", condition: "COMPLETE" }],
        },
        { name: "warm-up", image: "orders:1", essential: false },
      ],
      { failing: ["warm-up"] },
    );

    // Then the application ran, and both exit codes are there.
    assertObjectEquals(ran, ["warm-up", "app"]);
    assertIdentical(task.containers?.[0]?.exitCode, 0);
    assertIdentical(task.containers[1]?.exitCode, 1);
  });

  it("runs every container that would be running at the same time", async () => {
    // Given two essential containers that start together, one of them with a
    // sidecar waiting for it to be up.
    const { ran } = await ranTask([
      { name: "app", image: "orders:1" },
      { name: "worker", image: "orders:1" },
      {
        name: "sidecar",
        image: "orders:1",
        essential: false,
        dependsOn: [{ containerName: "app", condition: "START" }],
      },
    ]);

    // Then the first one ending the task did not keep the others from running.
    assertObjectEquals(ran, ["app", "worker", "sidecar"]);
  });

  it("never reaches a container waiting when the task ended", async () => {
    // Given a report that waits for an export, and an application that ends
    // the task while the export is what it waited for.
    const { ran, task } = await ranTask(
      [
        {
          name: "app",
          image: "orders:1",
        },
        {
          name: "export",
          image: "orders:1",
          essential: false,
          dependsOn: [{ containerName: "app", condition: "START" }],
        },
        {
          name: "report",
          image: "orders:1",
          essential: false,
          dependsOn: [{ containerName: "export", condition: "COMPLETE" }],
        },
      ],
      {},
    );

    // Then the report never started, and names the container that ended it.
    assertObjectEquals(ran, ["app", "export"]);
    assertUndefined(task.containers?.[2]?.exitCode);
    assertStringIncludes(task.containers?.[2]?.reason, "app");
  });

  it("counts a dependency nothing is bound to as met", async () => {
    // Given an application waiting for an agent Yulin cannot run.
    const { ran, task } = await ranTask(
      [
        {
          name: "app",
          image: "orders:1",
          dependsOn: [{ containerName: "agent", condition: "HEALTHY" }],
        },
        {
          name: "agent",
          image: "envoy:1",
          healthCheck: { command: ["CMD", "true"] },
        },
      ],
      { unbound: ["agent"] },
    );

    // Then the application runs all the same.
    assertObjectEquals(ran, ["app"]);
    assertStringIncludes(task.containers?.[1]?.reason, "Not simulated");
  });

  it("runs none of the containers left when the task is stopped", async () => {
    // Given a task whose first container stops the task it is in, as a Role
    // allowed to.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const ran: string[] = [];
    const started: { taskArn?: string } = {};
    await simEcsClusterFactory.make({}, simAws);
    const taskRole = await simIamRoleWithPolicyFactory.make(
      { roleName: "OrdersTaskRole", actions: ["ecs:StopTask"] },
      simAws,
    );
    ecs.bindContainer({
      family: "orders",
      containerName: "first",
      run: async () => {
        ran.push("first");
        await ecs.stopTask(new StopTaskCommand({ task: started.taskArn }));
      },
    });
    ecs.bindContainer({
      family: "orders",
      containerName: "second",
      run: () => {
        ran.push("second");
      },
    });
    await ecs.registerTaskDefinition(
      new RegisterTaskDefinitionCommand({
        family: "orders",
        taskRoleArn: taskRole.Arn,
        containerDefinitions: [
          { name: "first", image: "orders:1", essential: false },
          { name: "second", image: "orders:1" },
        ],
      }),
    );

    // When it runs.
    const run = await ecs.runTask(
      new RunTaskCommand({ taskDefinition: "orders" }),
    );
    started.taskArn = run.tasks?.[0]?.taskArn ?? "";
    await simAws.backgroundTasksComplete();

    // Then the second never ran, and is stopped with the rest of the task.
    const described = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [started.taskArn] }),
    );

    assertObjectEquals(ran, ["first"]);
    assertIdentical(described.tasks?.[0]?.stopCode, "UserInitiated");
    assertIdentical(described.tasks[0].containers?.[1]?.lastStatus, "STOPPED");
  });
});
