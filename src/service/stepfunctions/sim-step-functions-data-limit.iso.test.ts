import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import { statesTaskFunctionFactory } from "../../../test/stepfunctions/states-task-function.factory.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";

describe("How much data an execution carries", () => {
  const limit = 262_144;

  /**
   * Run a workflow whose task answers with one string of a given length.
   */
  async function runTask(
    length: number,
    fields: JSONObject = {},
  ): Promise<SimDescribeExecutionCommandOutput> {
    const simAws = new SimAws();
    const check = await statesTaskFunctionFactory.make(
      { handler: () => "x".repeat(length) },
      simAws,
    );
    const executionArn = await statesExecutionFactory.make(
      {
        state: { Type: "Task", Resource: check.arn, End: true, ...fields },
        states: { Compensate: { Type: "Pass", End: true } },
      },
      simAws,
    );

    return await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });
  }

  it("carries a result of exactly the limit", async () => {
    // Given a handler whose answer fills the limit, its two quotes included.
    // When its execution runs.
    const described = await runTask(limit - 2);

    // Then the result went through.
    assertIdentical(described.status, "SUCCEEDED");
  });

  it("fails a task that answers with more, whatever it would have kept", async () => {
    // Given a handler answering with one byte too many, and a ResultPath that
    // discards the answer.
    // When its execution runs.
    const described = await runTask(limit - 1, { ResultPath: null });

    // Then the task failed.
    assertIdentical(described.status, "FAILED");
    assertIdentical(described.error, "States.DataLimitExceeded");
    assertStringIncludes(described.cause ?? "", "Check");
  });

  it("catches the failure by name", async () => {
    // Given a task that catches the limit by name.
    // When it answers with too much.
    const described = await runTask(limit, {
      Catch: [
        { ErrorEquals: ["States.DataLimitExceeded"], Next: "Compensate" },
      ],
    });

    // Then the execution went on.
    assertIdentical(described.status, "SUCCEEDED");
  });

  it("fails a state whose caught error takes its input over the limit", async () => {
    // Given an input that fills the limit, and a catcher adding the error.
    const simAws = new SimAws();
    const check = await statesTaskFunctionFactory.make(
      {
        handler: (): never => {
          throw new Error("No places left");
        },
      },
      simAws,
    );
    const wrapper = JSON.stringify({ student: "" }).length;
    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: check.arn,
          End: true,
          Catch: [
            {
              ErrorEquals: ["States.ALL"],
              ResultPath: "$.error",
              Next: "Compensate",
            },
          ],
        },
        states: { Compensate: { Type: "Pass", End: true } },
        input: JSON.stringify({ student: "x".repeat(limit - wrapper) }),
      },
      simAws,
    );

    // When the execution has run.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    // Then the execution ended where the error was caught.
    assertIdentical(described.error, "States.DataLimitExceeded");
  });

  it("fails a state that builds an output over the limit", async () => {
    // Given a Pass state doubling an input of over half the limit.
    const simAws = new SimAws();
    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Pass",
          Parameters: { "one.$": "$", "other.$": "$" },
          End: true,
        },
        input: JSON.stringify("x".repeat(limit / 2)),
      },
      simAws,
    );

    // When the execution has run.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    // Then the state failed.
    assertIdentical(described.error, "States.DataLimitExceeded");
  });

  it("refuses an execution input over the limit, or one that is not JSON", async () => {
    // Given an input that is too large, and one that will not parse.
    // When an execution is started with each.
    const oversized = await assertThrowsErrorAsync(async () =>
      statesExecutionFactory.make(
        { input: JSON.stringify("x".repeat(limit)) },
        new SimAws(),
      ),
    );
    const malformed = await assertThrowsErrorAsync(async () =>
      statesExecutionFactory.make({ input: "{student}" }, new SimAws()),
    );

    // Then each is refused under the name the API gives it.
    assertIdentical(oversized.name, "ValidationException");
    assertIdentical(malformed.name, "InvalidExecutionInput");
  });
});
