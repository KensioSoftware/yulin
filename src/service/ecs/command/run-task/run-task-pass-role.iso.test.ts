import { RunTaskCommand } from "@aws-sdk/client-ecs";
import {
  assertArrayLength,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsAccessDeniedException } from "../../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Passing Roles to a simulated ECS task", () => {
  it("needs iam:PassRole on the task definition's Role", async () => {
    // Given a definition with a task Role, and a caller allowed only RunTask.
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    const taskRole = await simIamRoleWithPolicyFactory.make(
      { roleName: "OrdersTaskRole" },
      simAws,
    );
    await simEcsRegisteredTaskDefinitionFactory.make(
      { settings: { taskRoleArn: taskRole.Arn } },
      simAws,
    );
    const caller = await simIamRoleWithPolicyFactory.make(
      { roleName: "Dispatcher", actions: ["ecs:RunTask"] },
      simAws,
    );

    // When it runs a task.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .ecs()
          .runTask(new RunTaskCommand({ taskDefinition: "checkout" }), {
            caller: { kind: "arn", arn: caller.Arn },
          }),
    );

    // Then the Role it may not pass is what stops it.
    assertInstanceOf(error, SimEcsAccessDeniedException);
    assertStringIncludes(error.message, "iam:PassRole");
    assertStringIncludes(error.message, taskRole.Arn);
  });

  it("needs iam:PassRole on the Role an override names", async () => {
    // Given a definition with one Role, and a caller allowed to pass that one.
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    const [taskRole, otherRole] = await Promise.all(
      ["OrdersTaskRole", "AdminRole"].map(
        async (roleName) =>
          await simIamRoleWithPolicyFactory.make({ roleName }, simAws),
      ),
    );
    await simEcsRegisteredTaskDefinitionFactory.make(
      { settings: { taskRoleArn: taskRole?.Arn } },
      simAws,
    );
    const caller = await simIamRoleWithPolicyFactory.make(
      { roleName: "Dispatcher", actions: ["ecs:RunTask"] },
      simAws,
    );
    await simAws.iam().putRolePolicy({
      input: {
        RoleName: "Dispatcher",
        PolicyName: "PassTaskRole",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Action: "iam:PassRole",
            Resource: taskRole?.Arn,
          },
        }),
      },
    });
    const options = { caller: { kind: "arn", arn: caller.Arn } } as const;

    // When it runs the task as it is, and then as another Role.
    const run = await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }), options);
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().runTask(
          new RunTaskCommand({
            taskDefinition: "checkout",
            overrides: { taskRoleArn: otherRole?.Arn },
          }),
          options,
        ),
    );

    // Then only the Role it may pass is one it can run a task as.
    assertArrayLength(run.tasks, 1);
    assertInstanceOf(error, SimEcsAccessDeniedException);
    assertStringIncludes(error.message, "AdminRole");
    await simAws.backgroundTasksComplete();
  });
});
