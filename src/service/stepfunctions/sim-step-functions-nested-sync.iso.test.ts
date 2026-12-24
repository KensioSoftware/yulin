import {
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionRoleFactory } from "../../../test/stepfunctions/states-execution-role.factory.js";
import { statesMachineFactory } from "../../../test/stepfunctions/states-machine.factory.js";
import { runSimStatesTaskState } from "../../../test/stepfunctions/states-task-fixture.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";

describe("A Task state waiting for a nested execution", () => {
  interface Nested {
    readonly simAws: SimAws;
    readonly parent: SimDescribeExecutionCommandOutput;
  }

  /**
   * Run a workflow that starts another one built around one state, and waits
   * for it.
   */
  async function runNested(
    resource: string,
    child: JSONObject,
    actions: readonly string[] = ["states:*"],
  ): Promise<Nested> {
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });
    const roleArn = await statesExecutionRoleFactory.make(
      {
        statements: [{ Effect: "Allow", Action: [...actions], Resource: "*" }],
      },
      simAws,
    );
    const stateMachineArn = await statesMachineFactory.make(
      { name: "Child", roleArn, states: { Check: child } },
      simAws,
    );
    const parent = await runSimStatesTaskState(simAws, {
      roleArn,
      task: {
        Type: "Task",
        Resource: `arn:aws:states:::${resource}`,
        Parameters: {
          StateMachineArn: stateMachineArn,
          Name: "nested",
          Input: { "student.$": "$.student" },
        },
        End: true,
      },
      input: '{"student":"Wei"}',
    });

    return { simAws, parent };
  }

  async function statusOf(
    { simAws }: Nested,
    executionArn: string,
  ): Promise<string> {
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    return described.status;
  }

  function childArn({ parent }: Nested): string {
    return parent.executionArn
      .replace(":Enrolment:", ":Child:")
      .replace(/[^:]+$/, "nested");
  }

  it("answers with the finished execution, its output as a string", async () => {
    // Given a workflow whose child passes its input through.
    // When it waits for the child with .sync.
    const { parent } = await runNested("states:startExecution.sync", {
      Type: "Pass",
      End: true,
    });

    // Then its result is the finished child as DescribeExecution answers.
    const output = JSON.parse(parent.output ?? "{}") as JSONObject;

    assertIdentical(output["Status"], "SUCCEEDED");
    assertIdentical(output["Name"], "nested");
    assertIdentical(output["Input"], '{"student":"Wei"}');
    assertIdentical(output["Output"], '{"student":"Wei"}');
    assertIdentical(output["StopDate"], "2026-07-26T09:00:00.000Z");
  });

  it("answers with the output as JSON under .sync:2", async () => {
    // Given the same workflow.
    // When it waits for the child with .sync:2.
    const { parent } = await runNested("states:startExecution.sync:2", {
      Type: "Pass",
      End: true,
    });

    // Then the output is the value the child finished with.
    const output = JSON.parse(parent.output ?? "{}") as JSONObject;

    assertObjectEquals(output["Output"] as JSONObject, { student: "Wei" });
  });

  it("waits as long as the child does", async () => {
    // Given a child that waits for a minute.
    const nested = await runNested("states:startExecution.sync:2", {
      Type: "Wait",
      Seconds: 60,
      End: true,
    });

    assertIdentical(nested.parent.status, "RUNNING");

    // When the clock passes it.
    await nested.simAws.clock().advanceBy({ seconds: 60 });

    // Then both have finished.
    assertIdentical(await statusOf(nested, childArn(nested)), "SUCCEEDED");
    assertIdentical(
      await statusOf(nested, nested.parent.executionArn),
      "SUCCEEDED",
    );
  });

  it("fails with the child where the child fails", async () => {
    // Given a child that fails.
    // When a workflow waits for it.
    const { parent } = await runNested("states:startExecution.sync", {
      Type: "Fail",
      Error: "NoPlaces",
      Cause: "The course is full",
    });

    // Then the task fails, its cause being the child as JSON.
    assertIdentical(parent.status, "FAILED");
    assertIdentical(parent.error, "States.TaskFailed");

    const cause = JSON.parse(parent.cause ?? "{}") as JSONObject;

    assertIdentical(cause["Status"], "FAILED");
    assertIdentical(cause["Error"], "NoPlaces");
    assertIdentical(cause["Cause"], "The course is full");
  });

  it("stops the child when the parent is stopped", async () => {
    // Given a parent waiting for a child.
    const nested = await runNested("states:startExecution.sync", {
      Type: "Wait",
      Seconds: 60,
      End: true,
    });

    // When the parent is stopped.
    await nested.simAws.stepFunctions().stopExecution({
      input: { executionArn: nested.parent.executionArn },
    });
    await nested.simAws.backgroundTasksComplete();

    // Then the child is stopped with it.
    assertIdentical(await statusOf(nested, childArn(nested)), "ABORTED");
  });

  it("leaves a child running where the role may not stop it", async () => {
    // Given a parent whose role may start the child and nothing else.
    const nested = await runNested(
      "states:startExecution.sync",
      { Type: "Wait", Seconds: 60, End: true },
      ["states:StartExecution"],
    );

    // When the parent is stopped.
    await nested.simAws.stepFunctions().stopExecution({
      input: { executionArn: nested.parent.executionArn },
    });
    await nested.simAws.backgroundTasksComplete();

    // Then the child carries on.
    assertIdentical(await statusOf(nested, childArn(nested)), "RUNNING");
  });

  it("refuses a definition that waits from an EXPRESS state machine", async () => {
    // Given a definition waiting for a child inside a Map in a Parallel.
    const waiting = {
      StartAt: "Nest",
      States: {
        Nest: {
          Type: "Task",
          Resource: "arn:aws:states:::states:startExecution.sync",
          Parameters: { StateMachineArn: "child" },
          End: true,
        },
      },
    };
    const definition = JSON.stringify({
      StartAt: "Both",
      States: {
        Both: {
          Type: "Parallel",
          Branches: [
            {
              StartAt: "Each",
              States: {
                Each: { Type: "Map", ItemProcessor: waiting, End: true },
              },
            },
          ],
          End: true,
        },
      },
    });
    const simAws = new SimAws();
    const machine = {
      name: "Quick",
      roleArn: "arn:aws:iam::123456789012:role/WorkflowRole",
      type: "EXPRESS",
    };

    const { stateMachineArn } = await simAws
      .stepFunctions()
      .createStateMachine({
        input: {
          ...machine,
          definition: JSON.stringify({
            StartAt: "Done",
            States: { Done: { Type: "Succeed" } },
          }),
        },
      });

    // When one is created with it, and a good one is updated to it.
    const refusals = await Promise.all([
      assertThrowsErrorAsync(async () =>
        simAws.stepFunctions().createStateMachine({
          input: { ...machine, name: "Quicker", definition },
        }),
      ),
      assertThrowsErrorAsync(async () =>
        simAws
          .stepFunctions()
          .updateStateMachine({ input: { stateMachineArn, definition } }),
      ),
    ]);

    // Then both are refused, naming the state.
    for (const { message } of refusals) {
      assertStringIncludes(message, "The Task state Nest");
    }
  });
});
