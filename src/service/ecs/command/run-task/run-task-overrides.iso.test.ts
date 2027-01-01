import {
  DescribeTasksCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
  type TaskOverride,
} from "@aws-sdk/client-ecs";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsInvalidParameterException } from "../../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Overriding a simulated ECS task", () => {
  it("gives the handler the container's command, or its override", async () => {
    // Given one image that runs a different job for each command.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const commands: string[] = [];
    await simEcsClusterFactory.make({}, simAws);
    ecs.bindContainer({
      family: "jobs",
      containerName: "app",
      run: ({ command }) => {
        commands.push(command.join(" "));
      },
    });
    await ecs.registerTaskDefinition(
      new RegisterTaskDefinitionCommand({
        family: "jobs",
        containerDefinitions: [
          { name: "app", image: "jobs:1", command: ["serve"] },
        ],
      }),
    );

    // When it is run as it is, and then with a command of its own.
    await ecs.runTask(new RunTaskCommand({ taskDefinition: "jobs" }));
    await simAws.backgroundTasksComplete();
    await ecs.runTask(
      new RunTaskCommand({
        taskDefinition: "jobs",
        overrides: {
          containerOverrides: [{ name: "app", command: ["migrate", "--all"] }],
        },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then each run saw the command it was given.
    assertObjectEquals(commands, ["serve", "migrate --all"]);
  });

  it.each(["migrate", ["migrate", 1]])(
    "refuses a command that is not a list of strings",
    async (command) => {
      // Given a task definition.
      const simAws = new SimAws();
      await simEcsClusterFactory.make({}, simAws);
      await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

      // When a caller with no types to stop it overrides the command so.
      const error = await assertThrowsErrorAsync(
        async () =>
          await simAws.ecs().runTask({
            input: {
              taskDefinition: "checkout",
              overrides: {
                containerOverrides: [
                  { name: "app", command: command as string[] },
                ],
              },
            },
          }),
      );

      // Then the request is refused before any handler could be given it.
      assertInstanceOf(error, SimEcsInvalidParameterException);
      assertStringIncludes(error.message, "list of strings");
    },
  );

  it("reads no secret as an execution Role overridden with nothing", async () => {
    // Given a task definition with a secret and a Role to read it as.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await ecs.registerTaskDefinition(
      new RegisterTaskDefinitionCommand({
        family: "jobs",
        executionRoleArn: `arn:aws:iam::${simAws.defaultAccountId}:role/Pull`,
        containerDefinitions: [
          {
            name: "app",
            image: "jobs:1",
            secrets: [{ name: "PASSWORD", valueFrom: "/orders/password" }],
          },
        ],
      }),
    );

    // When a task is run with an empty Role in its place.
    const run = await ecs.runTask(
      new RunTaskCommand({
        taskDefinition: "jobs",
        overrides: { executionRoleArn: "" },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the task says it had no Role to read the secret as.
    const described = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [run.tasks?.[0]?.taskArn ?? ""] }),
    );
    assertStringIncludes(
      described.tasks?.[0]?.stoppedReason ?? "",
      "no executionRoleArn",
    );
  });

  it("reports what a task was run with", async () => {
    // Given a registered task definition.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

    // When a task is run on more capacity than the definition asks for.
    const run = await ecs.runTask(
      new RunTaskCommand({
        taskDefinition: "checkout",
        overrides: { cpu: "1024", memory: "2048" },
      }),
    );
    const described = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [run.tasks?.[0]?.taskArn ?? ""] }),
    );

    // Then the task reports it, with an entry for each container.
    assertObjectEquals(described.tasks?.[0]?.overrides, {
      cpu: "1024",
      memory: "2048",
      containerOverrides: [{ name: "app" }],
    });
    await simAws.backgroundTasksComplete();
  });

  it.each<[string, TaskOverride, string]>([
    [
      "an override that names no container",
      { containerOverrides: [{ command: ["migrate"] }] },
      "needs the name of the container",
    ],
    [
      "overrides longer than ECS takes",
      {
        containerOverrides: [{ name: "app", command: ["x".repeat(8192)] }],
      },
      "at most 8192 characters",
    ],
  ])("refuses %s", async (_name, overrides, message) => {
    // Given a registered task definition.
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

    // When a task is run with it.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .ecs()
          .runTask(
            new RunTaskCommand({ taskDefinition: "checkout", overrides }),
          ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, message);
  });

  it("refuses a startedBy with a character ECS does not take", async () => {
    // Given a registered task definition.
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

    // When a task is run by something with a space in its name.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().runTask(
          new RunTaskCommand({
            taskDefinition: "checkout",
            startedBy: "nightly batch",
          }),
        ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertIdentical(
      error.message,
      "startedBy is too long, or has a character ECS does not take.",
    );
  });
});
