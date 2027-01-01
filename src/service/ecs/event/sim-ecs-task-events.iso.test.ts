import {
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
  StopTaskCommand,
} from "@aws-sdk/client-ecs";
import { PutRuleCommand, PutTargetsCommand } from "@aws-sdk/client-eventbridge";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertObjectMatches,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import { simEcsServiceFactory } from "../service/sim-ecs-service.factory.js";
import { SimEcs } from "../sim-ecs.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("ECS Task State Change events", () => {
  interface TaskEvent {
    readonly source: string;
    readonly "detail-type": string;
    readonly resources: readonly string[];
    readonly detail: {
      readonly version: number;
      readonly group: string;
      readonly lastStatus: string;
      readonly containers: readonly { readonly lastStatus: string }[];
    };
  }

  /**
   * A cluster and a task definition, with a queue taking what a rule matches.
   */
  async function givenAListeningQueue(
    simAws: SimAws,
    detail?: object,
  ): Promise<() => Promise<readonly TaskEvent[]>> {
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:task-events`;
    const { QueueUrl } = await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "task-events",
        Attributes: {
          Policy: JSON.stringify({
            Version: "2012-10-17",
            Statement: {
              Effect: "Allow",
              Principal: { Service: "events.amazonaws.com" },
              Action: "sqs:SendMessage",
              Resource: queueArn,
            },
          }),
        },
      }),
    );
    await simAws.eventBridge().putRule(
      new PutRuleCommand({
        Name: "tasks",
        EventPattern: JSON.stringify({
          source: ["aws.ecs"],
          "detail-type": ["ECS Task State Change"],
          ...(detail !== undefined && { detail }),
        }),
      }),
    );
    await simAws.eventBridge().putTargets(
      new PutTargetsCommand({
        Rule: "tasks",
        Targets: [{ Id: "queue", Arn: queueArn }],
      }),
    );

    return async () => {
      await simAws.backgroundTasksComplete();
      const received = await simAws
        .sqs()
        .receiveMessage(
          new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10 }),
        );

      return (received.Messages ?? []).map(
        ({ Body }) => JSON.parse(Body) as TaskEvent,
      );
    };
  }

  it("sends one for each state a task and its container go through", async () => {
    // Given a queue listening for task state changes.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws);
    simAws.ecs().bindContainer({
      family: "checkout",
      containerName: "app",
      run: () => undefined,
    });

    // When a task runs to its end.
    const run = await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }));
    const received = await events();

    // Then there is an event for each state, and the last says how it ended.
    assertObjectEquals(
      received.map(({ detail }) => [
        detail.version,
        detail.lastStatus,
        detail.containers[0]?.lastStatus,
      ]),
      [
        [1, "PROVISIONING", "PENDING"],
        [2, "RUNNING", "PENDING"],
        [3, "RUNNING", "RUNNING"],
        [4, "RUNNING", "STOPPED"],
        [5, "STOPPED", "STOPPED"],
      ],
    );
    assertObjectEquals(received[4]?.resources, [run.tasks?.[0]?.taskArn]);
    assertObjectMatches(received[4].detail, {
      taskArn: run.tasks?.[0]?.taskArn,
      group: "family:checkout",
      desiredStatus: "STOPPED",
      stopCode: "EssentialContainerExited",
    });
  });

  it("matches a rule for the tasks that failed", async () => {
    // Given a rule for tasks that stopped with a container's exit code of 1,
    // which is the pattern AWS documents for finding failed tasks.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws, {
      lastStatus: ["STOPPED"],
      containers: { exitCode: [1] },
    });
    const ecs = simAws.ecs();
    ecs.bindContainer({
      family: "checkout",
      containerName: "app",
      run: () => undefined,
    });
    ecs.bindContainer({
      family: "failing",
      containerName: "app",
      run: () => {
        throw new Error("no orders");
      },
    });
    await ecs.registerTaskDefinition(
      new RegisterTaskDefinitionCommand({
        family: "failing",
        containerDefinitions: [{ name: "app", image: "failing:1" }],
      }),
    );

    // When one task succeeds and one fails.
    await ecs.runTask(new RunTaskCommand({ taskDefinition: "checkout" }));
    await ecs.runTask(new RunTaskCommand({ taskDefinition: "failing" }));
    const received = await events();

    // Then only the failed one is there.
    assertArrayLength(received, 1);
    assertIdentical(received[0].detail.group, "family:failing");
  });

  it("sends the desired status changing before the task stops", async () => {
    // Given a queue listening for tasks asked to stop.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws, {
      desiredStatus: ["STOPPED"],
    });

    // When a task is stopped before it has run.
    const run = await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }));
    await simAws
      .ecs()
      .stopTask(new StopTaskCommand({ task: run.tasks?.[0]?.taskArn }));
    const received = await events();

    // Then the first event has the task still where it had got to.
    assertIdentical(received[0]?.detail.lastStatus, "PROVISIONING");
    assertIdentical(received.at(-1)?.detail.lastStatus, "STOPPED");
  });

  it("sends the events of a service's tasks as well", async () => {
    // Given a queue listening for tasks that are up.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws, {
      lastStatus: ["RUNNING"],
      desiredStatus: ["RUNNING"],
    });
    simAws.ecs().bindContainer({
      family: "checkout",
      containerName: "app",
      run: () => undefined,
    });

    // When a service brings up two.
    await simEcsServiceFactory.make({ desiredCount: 2 }, simAws);
    const received = await events();

    // Then each of them is there once, under the service's name, with its
    // container up.
    assertArrayLength(received, 2);
    assertIdentical(received[0].detail.group, "service:checkout");
    assertIdentical(received[0].detail.containers[0]?.lastStatus, "RUNNING");
  });

  it("sends them whatever the Account is denied", async () => {
    // Given an Account no principal of which may put events on a bus.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws, {
      lastStatus: ["STOPPED"],
    });
    simAws.organizations().attachServiceControlPolicy(simAws.defaultAccountId, {
      Version: "2012-10-17",
      Statement: {
        Effect: "Deny",
        Action: "events:PutEvents",
        Resource: "*",
      },
    });

    // When a task runs.
    await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }));

    // Then its events arrive, since ECS is what puts them there.
    assertArrayLength(await events(), 1);
  });

  it("goes on sending them after the environment is closed", async () => {
    // Given an environment with a service, which has been closed.
    const simAws = new SimAws();
    const events = await givenAListeningQueue(simAws, {
      lastStatus: ["STOPPED"],
    });
    await simEcsServiceFactory.make({}, simAws);
    await simAws.backgroundTasksComplete();
    await simAws.close();

    // When another task is run in it.
    await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }));
    const received = await events();

    // Then there is an event for that task, and none for the service's.
    assertArrayLength(received, 1);
    assertIdentical(received[0].detail.group, "family:checkout");
  });

  it("sends nothing from simulated ECS on its own", async () => {
    // Given simulated ECS with no simulated AWS around it.
    const simEcs = new SimEcs();
    await simEcs.createCluster({ input: {} });
    await simEcs.registerTaskDefinition({
      input: {
        family: "checkout",
        containerDefinitions: [{ name: "app", image: "checkout:1" }],
      },
    });

    // When a task is run, there is no bus for its events to go to.
    const run = await simEcs.runTask({ input: { taskDefinition: "checkout" } });

    // Then the task is started all the same.
    assertArrayLength(run.tasks, 1);
    assertArrayEmpty(run.failures);
  });
});
