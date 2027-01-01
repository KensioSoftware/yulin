import {
  DeregisterTaskDefinitionCommand,
  ListTasksCommand,
  RunTaskCommand,
  type RunTaskCommandInput,
} from "@aws-sdk/client-ecs";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertNotEqual,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsConflictException } from "../../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Repeating an ECS RunTaskCommand with its client token", () => {
  const hour = 60 * 60 * 1000;
  const input: RunTaskCommandInput = {
    taskDefinition: "checkout",
    clientToken: "order-1",
  };

  /**
   * A cluster, a task definition and the task one request started.
   */
  async function givenATaskWasRun(simAws: SimAws): Promise<string> {
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const run = await simAws.ecs().runTask(new RunTaskCommand(input));
    const taskArn = run.tasks?.[0]?.taskArn;
    assertNonNullable(taskArn);

    return taskArn;
  }

  it("answers with the task the first request started", async () => {
    // Given a request that started a task.
    const simAws = new SimAws();
    const taskArn = await givenATaskWasRun(simAws);

    // When it is sent again before the task has stopped.
    const again = await simAws.ecs().runTask(new RunTaskCommand(input));

    // Then it names the same task, and there is still only one.
    assertIdentical(again.tasks?.[0]?.taskArn, taskArn);
    const listed = await simAws.ecs().listTasks(new ListTasksCommand({}));
    assertArrayLength(listed.taskArns, 1);
    await simAws.backgroundTasksComplete();
  });

  it("says little about a task that has stopped since", async () => {
    // Given a request whose task has stopped.
    const simAws = new SimAws();
    const taskArn = await givenATaskWasRun(simAws);
    await simAws.backgroundTasksComplete();

    // When it is sent again.
    const again = await simAws.ecs().runTask(new RunTaskCommand(input));

    // Then the task is named with its status and nothing else.
    assertObjectEquals(again.tasks, [
      { taskArn, lastStatus: "STOPPED", desiredStatus: "STOPPED" },
    ]);
  });

  it("answers after the revision it ran was deregistered", async () => {
    // Given a request whose task definition has since been deregistered.
    const simAws = new SimAws();
    const taskArn = await givenATaskWasRun(simAws);
    await simAws
      .ecs()
      .deregisterTaskDefinition(
        new DeregisterTaskDefinitionCommand({ taskDefinition: "checkout:1" }),
      );

    // When it is sent again.
    const again = await simAws.ecs().runTask(new RunTaskCommand(input));

    // Then it still names the task it started.
    assertIdentical(again.tasks?.[0]?.taskArn, taskArn);
    await simAws.backgroundTasksComplete();
  });

  it("refuses the token on a different request", async () => {
    // Given a request that started a task.
    const simAws = new SimAws();
    const taskArn = await givenATaskWasRun(simAws);

    // When its token is used to ask for something else.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().runTask(new RunTaskCommand({ ...input, count: 2 })),
    );

    // Then it is a conflict naming the task the token belongs to.
    assertInstanceOf(error, SimEcsConflictException);
    assertObjectEquals(error.resourceIds, [taskArn]);
    await simAws.backgroundTasksComplete();
  });

  it("forgets the token an hour after its task stopped", async () => {
    // Given a request whose task stopped an hour ago.
    const simAws = new SimAws();
    const taskArn = await givenATaskWasRun(simAws);
    await simAws.backgroundTasksComplete();
    await simAws.clock().advanceBy(hour);

    // When it is sent again.
    const again = await simAws.ecs().runTask(new RunTaskCommand(input));

    // Then it starts another task.
    const anotherArn = again.tasks?.[0]?.taskArn;
    assertNonNullable(anotherArn);
    assertNotEqual(anotherArn, taskArn);
    await simAws.backgroundTasksComplete();
  });
});
