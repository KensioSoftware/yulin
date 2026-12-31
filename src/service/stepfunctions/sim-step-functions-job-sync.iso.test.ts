import { setTimeout as sleep } from "node:timers/promises";

import {
  assertArrayEquals,
  assertIdentical,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionRoleFactory } from "../../../test/stepfunctions/states-execution-role.factory.js";
import { runSimStatesTaskState } from "../../../test/stepfunctions/states-task-fixture.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import { simEcsClusterFactory } from "../ecs/cluster/sim-ecs-cluster.factory.js";
import {
  simEcsFargateSettings,
  simEcsRegisteredTaskDefinitionFactory,
} from "../ecs/task-definition/sim-ecs-registered-task-definition.factory.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";

describe("A Task state waiting for a job", () => {
  function aStoppedClock(): SimAws {
    return new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });
  }

  async function run(
    simAws: SimAws,
    call: string,
    parameters: JSONObject,
  ): Promise<string> {
    const roleArn = await statesExecutionRoleFactory.make(
      { statements: [{ Effect: "Allow", Action: "*", Resource: "*" }] },
      simAws,
    );
    const { executionArn } = await runSimStatesTaskState(simAws, {
      roleArn,
      task: {
        Type: "Task",
        Resource: `arn:aws:states:::${call}`,
        Parameters: parameters,
        End: true,
      },
    });

    return executionArn;
  }

  async function described(
    simAws: SimAws,
    executionArn: string,
  ): Promise<SimDescribeExecutionCommandOutput> {
    return await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });
  }

  describe("in ECS", () => {
    /**
     * A cluster and a task definition whose container runs the handler.
     */
    async function givenAContainer(
      simAws: SimAws,
      handler: () => unknown,
    ): Promise<void> {
      await simEcsClusterFactory.make({}, simAws);
      await simEcsRegisteredTaskDefinitionFactory.make(
        { settings: simEcsFargateSettings },
        simAws,
      );
      simAws.ecs().bindContainer({
        family: "checkout",
        containerName: "app",
        run: async () => {
          await handler();
        },
      });
    }

    const parameters = {
      TaskDefinition: "checkout",
      LaunchType: "FARGATE",
      NetworkConfiguration: {
        AwsvpcConfiguration: { Subnets: ["subnet-1"] },
      },
    };

    it("answers with the stopped task", async () => {
      // Given a container that reads what the state passed it, and a
      // definition carrying the network fields a real one does.
      const simAws = aStoppedClock();
      let course: string | undefined;

      await givenAContainer(simAws, () => undefined);
      simAws.ecs().bindContainer({
        family: "checkout",
        containerName: "app",
        run: () => {
          course = process.env["COURSE"];
        },
      });

      // When the workflow runs it and waits.
      const executionArn = await run(simAws, "ecs:runTask.sync", {
        ...parameters,
        Overrides: {
          ContainerOverrides: [
            {
              Name: "app",
              Command: ["enrol"],
              Environment: [{ Name: "COURSE", Value: "HSK 1" }],
            },
          ],
        },
      });

      const { status } = await described(simAws, executionArn);

      assertIdentical(status, "RUNNING");

      await simAws.backgroundTasksComplete();

      // Then the state's result is the task, once it had stopped.
      const finished = await described(simAws, executionArn);
      const output = JSON.parse(finished.output ?? "{}") as JSONObject;

      assertIdentical(course, "HSK 1");
      assertIdentical(finished.status, "SUCCEEDED");
      assertIdentical(output["LastStatus"], "STOPPED");
      assertIdentical(output["StopCode"], "EssentialContainerExited");
    });

    it("waits for a container that does real work", async () => {
      // Given a container that takes longer over its work than the simulator
      // takes to look at the task a hundred times.
      const simAws = aStoppedClock();

      await givenAContainer(simAws, async () => {
        await sleep(40);
      });

      // When the workflow runs it and waits.
      const executionArn = await run(simAws, "ecs:runTask.sync", parameters);

      await simAws.backgroundTasksComplete();

      // Then the execution has finished, without the clock being moved.
      const { status } = await described(simAws, executionArn);

      assertIdentical(status, "SUCCEEDED");
    });

    it("fails where a container exits badly", async () => {
      // Given a container that raises.
      const simAws = aStoppedClock();

      await givenAContainer(simAws, () => {
        throw new Error("No places left");
      });

      // When the workflow runs it and waits.
      const executionArn = await run(simAws, "ecs:runTask.sync", parameters);

      await simAws.backgroundTasksComplete();

      // Then the state fails with the stopped task as its cause.
      const failed = await described(simAws, executionArn);

      assertIdentical(failed.error, "States.TaskFailed");
      assertStringIncludes(failed.cause ?? "", '"ExitCode":1');
    });

    it("waits for every task a Count starts", async () => {
      // Given a container that exits badly the second time it runs.
      const simAws = aStoppedClock();
      let runs = 0;

      await givenAContainer(simAws, () => {
        runs += 1;

        if (runs === 2) {
          throw new Error("No places left");
        }
      });

      // When the workflow runs two of it and waits.
      const executionArn = await run(simAws, "ecs:runTask.sync", {
        ...parameters,
        Count: 2,
      });

      await simAws.backgroundTasksComplete();

      // Then the state fails with the task that went wrong as its cause.
      const failed = await described(simAws, executionArn);

      assertIdentical(runs, 2);
      assertIdentical(failed.error, "States.TaskFailed");
      assertStringIncludes(failed.cause ?? "", '"ExitCode":1');
    });

    it("answers at once without .sync", async () => {
      // Given a container.
      const simAws = aStoppedClock();

      await givenAContainer(simAws, () => undefined);

      // When the workflow runs it without waiting.
      const executionArn = await run(simAws, "ecs:runTask", parameters);

      // Then the state's result is what RunTask answered.
      const finished = await described(simAws, executionArn);
      const output = JSON.parse(finished.output ?? "{}") as {
        Tasks: { LastStatus: string }[];
      };

      assertIdentical(output.Tasks[0]?.LastStatus, "PROVISIONING");
    });

    it("stops the tasks when the execution is stopped", async () => {
      // Given an execution waiting for two tasks that have not started.
      const simAws = aStoppedClock();

      await givenAContainer(simAws, () => undefined);

      const executionArn = await run(simAws, "ecs:runTask.sync", {
        ...parameters,
        Count: 2,
      });

      // When the execution is stopped.
      await simAws.stepFunctions().stopExecution({ input: { executionArn } });
      await simAws.backgroundTasksComplete();

      // Then so are the tasks.
      const { taskArns } = await simAws
        .ecs()
        .listTasks({ input: { desiredStatus: "STOPPED" } });
      const { tasks } = await simAws
        .ecs()
        .describeTasks({ input: { tasks: [...(taskArns ?? [])] } });

      const { status } = await described(simAws, executionArn);

      assertIdentical(status, "ABORTED");
      assertArrayEquals(
        tasks?.map(({ stopCode }) => stopCode),
        ["UserInitiated", "UserInitiated"],
      );
    });
  });

  describe("in Athena", () => {
    const query = "SELECT count(*) FROM enrolments";
    const parameters = { QueryString: query, WorkGroup: "analytics" };

    async function givenAWorkGroup(simAws: SimAws): Promise<void> {
      await simAws.s3().createBucket({ input: { Bucket: "school-results" } });
      await simAws.athena().createWorkGroup({
        input: {
          Name: "analytics",
          Configuration: {
            ResultConfiguration: { OutputLocation: "s3://school-results/q/" },
          },
        },
      });
    }

    it("answers with the finished query", async () => {
      // Given a query a test has given rows to.
      const simAws = aStoppedClock();

      await givenAWorkGroup(simAws);
      simAws
        .athena()
        .results()
        .onQuery(query, { rows: [["42"]] });

      // When the workflow runs it and waits.
      const executionArn = await run(
        simAws,
        "athena:startQueryExecution.sync",
        parameters,
      );

      await simAws.backgroundTasksComplete();

      // Then the state's result is the query, which had succeeded.
      const finished = await described(simAws, executionArn);
      const output = JSON.parse(finished.output ?? "{}") as {
        QueryExecution: { Status: { State: string } };
      };

      assertIdentical(output.QueryExecution.Status.State, "SUCCEEDED");
    });

    it("fails where the query fails", async () => {
      // Given a query a test says fails.
      const simAws = aStoppedClock();

      await givenAWorkGroup(simAws);
      simAws
        .athena()
        .results()
        .onQuery(query, { failsWith: "line 1:1: no such table" });

      // When the workflow runs it and waits.
      const executionArn = await run(
        simAws,
        "athena:startQueryExecution.sync",
        parameters,
      );

      await simAws.backgroundTasksComplete();

      // Then the state fails with the query as its cause.
      const failed = await described(simAws, executionArn);

      assertIdentical(failed.error, "States.TaskFailed");
      assertStringIncludes(failed.cause ?? "", "no such table");
    });

    it("stops the query when the execution is stopped", async () => {
      // Given an execution waiting for a query.
      const simAws = aStoppedClock();

      await givenAWorkGroup(simAws);

      const executionArn = await run(
        simAws,
        "athena:startQueryExecution.sync",
        parameters,
      );

      // When the execution is stopped.
      await simAws.stepFunctions().stopExecution({ input: { executionArn } });
      await simAws.backgroundTasksComplete();

      // Then so is the query.
      const { status } = await described(simAws, executionArn);
      const [stopped] = simAws.athena().queryExecutions();

      assertIdentical(status, "ABORTED");
      assertIdentical(stopped?.state, "CANCELLED");
    });
  });
});
