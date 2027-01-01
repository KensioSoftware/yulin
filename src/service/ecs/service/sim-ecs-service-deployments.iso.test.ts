import {
  CreateServiceCommand,
  DescribeServicesCommand,
  DescribeTasksCommand,
  StopTaskCommand,
  UpdateServiceCommand,
  type UpdateServiceCommandInput,
} from "@aws-sdk/client-ecs";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertNotEqual,
  assertObjectEquals,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import {
  SimEcsAccessDeniedException,
  SimEcsInvalidParameterException,
} from "../error/sim-ecs.error.js";
import {
  simEcsFargateSettings,
  simEcsRegisteredTaskDefinitionFactory,
} from "../task-definition/sim-ecs-registered-task-definition.factory.js";
import type { SimEcsServiceDeploymentDetail } from "./sim-ecs-service-detail.js";

describe("Deployments of a simulated ECS service", () => {
  const network = (subnet: string) => ({
    awsvpcConfiguration: { subnets: [subnet] },
  });

  /**
   * A service on Fargate that wants two tasks, before any has come up.
   */
  async function givenAService(): Promise<SimAws> {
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
        desiredCount: 2,
        launchType: "FARGATE",
        networkConfiguration: network("subnet-1"),
      }),
    );

    return simAws;
  }

  async function deploymentOf(
    simAws: SimAws,
  ): Promise<SimEcsServiceDeploymentDetail> {
    const described = await simAws
      .ecs()
      .describeServices(
        new DescribeServicesCommand({ services: ["checkout"] }),
      );
    const deployments = described.services?.[0]?.deployments;
    assertArrayLength(deployments, 1);

    return deployments[0];
  }

  it("completes once every task the service wants is running", async () => {
    // Given a service whose tasks have not come up.
    const simAws = await givenAService();

    // When its deployment is described before they do and then after.
    const before = await deploymentOf(simAws);
    await simAws.backgroundTasksComplete();
    const after = await deploymentOf(simAws);

    // Then the one deployment goes from in progress to completed.
    assertObjectMatches(before, {
      status: "PRIMARY",
      rolloutState: "IN_PROGRESS",
      pendingCount: 2,
      runningCount: 0,
    });
    assertObjectMatches(after, {
      id: before.id,
      status: "PRIMARY",
      rolloutState: "COMPLETED",
      pendingCount: 0,
      runningCount: 2,
    });
  });

  it.each<[string, UpdateServiceCommandInput]>([
    ["a forced deployment", { service: "checkout", forceNewDeployment: true }],
    [
      "another network",
      { service: "checkout", networkConfiguration: network("subnet-2") },
    ],
    [
      "another platform version",
      { service: "checkout", platformVersion: "1.4.0" },
    ],
  ])("replaces every task for %s", async (_name, input) => {
    // Given a service running two tasks.
    const simAws = await givenAService();
    await simAws.backgroundTasksComplete();
    const service = simAws.ecs().service("checkout");
    const before = service.tasks.running();
    const { id } = await deploymentOf(simAws);

    // When it is updated.
    await simAws.ecs().updateService(new UpdateServiceCommand(input));
    await simAws.backgroundTasksComplete();

    // Then it is on a new deployment running two other tasks.
    const after = await deploymentOf(simAws);

    assertNotEqual(after.id, id);
    assertIdentical(after.runningCount, 2);
    assertTrue(before.every((task) => task.lastStatus === "STOPPED"));
    assertIdentical(service.tasks.running()[0]?.toOutput().startedBy, after.id);
  });

  it("keeps its tasks for a change to how the next ones start", async () => {
    // Given a service running two tasks.
    const simAws = await givenAService();
    await simAws.backgroundTasksComplete();
    const service = simAws.ecs().service("checkout");
    const before = service.tasks.running();

    // When it moves onto a capacity provider strategy.
    await simAws.ecs().updateService(
      new UpdateServiceCommand({
        service: "checkout",
        desiredCount: 3,
        enableExecuteCommand: true,
        capacityProviderStrategy: [{ capacityProvider: "FARGATE_SPOT" }],
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the tasks it had are still there, and the one it added is on the
    // new provider.
    const [first, second, third] = service.tasks.running();

    assertObjectEquals(
      [first?.taskId, second?.taskId],
      before.map((task) => task.taskId),
    );
    assertIdentical(third?.toOutput().capacityProviderName, "FARGATE_SPOT");
    assertUndefined(service.toOutput().launchType);
  });

  it("changes nothing when an update cannot be launched", async () => {
    // Given a service, and a revision with no network mode of its own.
    const simAws = await givenAService();
    await simAws.backgroundTasksComplete();
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const service = simAws.ecs().service("checkout");
    const { taskDefinitionArn } = service;

    // When the service is moved onto it and scaled.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().updateService(
          new UpdateServiceCommand({
            service: "checkout",
            taskDefinition: "checkout:2",
            desiredCount: 5,
          }),
        ),
    );

    // Then it is refused, and the service is as it was.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertIdentical(service.taskDefinitionArn, taskDefinitionArn);
    assertIdentical(service.desiredCount, 2);
  });

  it("starts another task for one that was stopped", async () => {
    // Given a service running two tasks.
    const simAws = await givenAService();
    const ecs = simAws.ecs();
    await simAws.backgroundTasksComplete();
    const service = ecs.service("checkout");
    const [stopping, staying] = service.tasks.running();
    assertNonNullable(stopping);

    // When one of them is stopped.
    await ecs.stopTask(
      new StopTaskCommand({ task: stopping.taskArn, reason: "leaking" }),
    );
    await simAws.backgroundTasksComplete();

    // Then it stopped for the reason given, and the service is back to two
    // with the other one still running.
    const described = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [stopping.taskArn] }),
    );

    assertObjectMatches(described.tasks?.[0] ?? {}, {
      lastStatus: "STOPPED",
      stopCode: "UserInitiated",
      stoppedReason: "leaking",
    });
    assertArrayLength(service.tasks.running(), 2);
    assertIdentical(service.tasks.running()[0]?.taskId, staying?.taskId);
  });

  it("starts another task for the only one it had", async () => {
    // Given a service scaled to one task.
    const simAws = await givenAService();
    const ecs = simAws.ecs();
    await ecs.updateService(
      new UpdateServiceCommand({ service: "checkout", desiredCount: 1 }),
    );
    await simAws.backgroundTasksComplete();
    const service = ecs.service("checkout");
    const [only] = service.tasks.running();

    // When it is stopped twice over.
    const stop = new StopTaskCommand({ task: only?.taskArn });
    await ecs.stopTask(stop);
    await ecs.stopTask(stop);
    await simAws.backgroundTasksComplete();

    // Then the service is running one task again, and it is another one.
    const running = service.tasks.running();

    assertArrayLength(running, 1);
    assertNotEqual(running[0].taskId, only?.taskId);
  });

  it("needs iam:PassRole to put a service on a definition's Roles", async () => {
    // Given a service, a revision with a task Role, and a caller allowed to
    // create and update services only.
    const simAws = await givenAService();
    const ecs = simAws.ecs();
    const taskRole = await simIamRoleWithPolicyFactory.make(
      { roleName: "OrdersTaskRole" },
      simAws,
    );
    await simEcsRegisteredTaskDefinitionFactory.make(
      { settings: { ...simEcsFargateSettings, taskRoleArn: taskRole.Arn } },
      simAws,
    );
    const caller = await simIamRoleWithPolicyFactory.make(
      { roleName: "Deployer", actions: ["ecs:*Service"] },
      simAws,
    );
    const options = { caller: { kind: "arn", arn: caller.Arn } } as const;

    // When it scales the service, moves it onto the revision, and creates
    // another service from it.
    await ecs.updateService(
      new UpdateServiceCommand({ service: "checkout", desiredCount: 1 }),
      options,
    );
    const errors = [
      await assertThrowsErrorAsync(
        async () =>
          await ecs.updateService(
            new UpdateServiceCommand({
              service: "checkout",
              taskDefinition: "checkout:2",
            }),
            options,
          ),
      ),
      await assertThrowsErrorAsync(
        async () =>
          await ecs.createService(
            new CreateServiceCommand({
              serviceName: "other",
              taskDefinition: "checkout:2",
              desiredCount: 1,
              networkConfiguration: network("subnet-1"),
            }),
            options,
          ),
      ),
    ];

    // Then only the scaling went through.
    for (const error of errors) {
      assertInstanceOf(error, SimEcsAccessDeniedException);
      assertStringIncludes(error.message, "iam:PassRole");
    }

    await simAws.backgroundTasksComplete();
  });
});
