import {
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import { statesTaskFunctionFactory } from "../../../test/stepfunctions/states-task-function.factory.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";

describe("How long a Task state waits", () => {
  /**
   * A simulation whose clock stands still, holding a function that keeps its
   * task waiting for a token nothing sends back.
   */
  async function givenAFunctionNothingAnswersFor(): Promise<SimAws> {
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });

    await statesTaskFunctionFactory.make({}, simAws);

    return simAws;
  }

  function waitForToken(fields: JSONObject): JSONObject {
    return {
      Type: "Task",
      Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
      Parameters: {
        FunctionName: "check-enrolment",
        Payload: { "token.$": "$$.Task.Token" },
      },
      ...fields,
      End: true,
    };
  }

  async function runFor(
    simAws: SimAws,
    fields: JSONObject,
    input = "{}",
  ): Promise<SimDescribeExecutionCommandOutput> {
    const executionArn = await statesExecutionFactory.make(
      {
        state: waitForToken(fields),
        states: { Compensate: { Type: "Pass", End: true } },
        input,
      },
      simAws,
    );

    await simAws.clock().advanceBy({ minutes: 5 });

    return await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });
  }

  it("gives up on a task that has run past its TimeoutSeconds", async () => {
    // Given a task nothing answers, allowed fifteen seconds.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the clock passes that.
    const described = await runFor(simAws, { TimeoutSeconds: 15 });

    // Then the execution failed at the instant the time ran out.
    assertIdentical(described.status, "FAILED");
    assertIdentical(described.error, "States.Timeout");
    assertStringIncludes(described.cause ?? "", "TimeoutSeconds");
    assertIdentical(
      described.stopDate?.toISOString(),
      "2026-07-26T09:00:15.000Z",
    );
  });

  it("gives up on a task nothing has sent a heartbeat for", async () => {
    // Given a task carrying both fields, the heartbeat being the shorter.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the clock passes that.
    const described = await runFor(simAws, {
      TimeoutSeconds: 60,
      HeartbeatSeconds: 25,
    });

    // Then the failure is the one a missed heartbeat gives.
    assertIdentical(described.error, "States.HeartbeatTimeout");
    assertIdentical(
      described.stopDate?.toISOString(),
      "2026-07-26T09:00:25.000Z",
    );
  });

  it("reads both timeouts out of the input", async () => {
    // Given a task whose input says how long it may take.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the clock passes the shorter of the two.
    const described = await runFor(
      simAws,
      {
        TimeoutSecondsPath: "$.allowed",
        HeartbeatSecondsPath: "$.quiet",
      },
      '{"allowed":50,"quiet":40}',
    );

    // Then the execution failed on the number the input held.
    assertIdentical(described.error, "States.HeartbeatTimeout");
    assertIdentical(
      described.stopDate?.toISOString(),
      "2026-07-26T09:00:40.000Z",
    );
  });

  it("fails a task whose input has the heartbeat outlast it", async () => {
    // Given an input whose heartbeat is as long as its timeout.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the task reads both.
    const described = await runFor(
      simAws,
      {
        TimeoutSecondsPath: "$.allowed",
        HeartbeatSecondsPath: "$.quiet",
      },
      '{"allowed":40,"quiet":40}',
    );

    // Then the execution fails before the task starts.
    assertIdentical(described.error, "States.Runtime");
    assertStringIncludes(described.cause ?? "", "smaller than the timeout");
  });

  it("fails a task whose path holds no timeout", async () => {
    // Given an input holding something that is not a number of seconds.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the task reads its timeout from it.
    const described = await runFor(
      simAws,
      { TimeoutSecondsPath: "$.allowed" },
      '{"allowed":"soon"}',
    );

    // Then the state fails, naming the field and what it found.
    assertIdentical(described.error, "States.Runtime");
    assertStringIncludes(described.cause ?? "", "TimeoutSecondsPath");
    assertStringIncludes(described.cause ?? "", '"soon"');
  });

  it("gives every retried attempt its own time", async () => {
    // Given a task that tries again once when it times out, and compensates
    // after that.
    const simAws = await givenAFunctionNothingAnswersFor();

    // When the clock passes both attempts.
    const described = await runFor(simAws, {
      HeartbeatSeconds: 15,
      Retry: [
        {
          ErrorEquals: ["States.Timeout"],
          IntervalSeconds: 10,
          MaxAttempts: 1,
        },
      ],
      Catch: [
        {
          ErrorEquals: ["States.HeartbeatTimeout"],
          Next: "Compensate",
          ResultPath: "$.error",
        },
      ],
    });

    // Then the second attempt had fifteen seconds of its own, after the ten
    // the retrier waited.
    assertIdentical(described.status, "SUCCEEDED");
    assertIdentical(
      described.stopDate?.toISOString(),
      "2026-07-26T09:00:40.000Z",
    );
    assertObjectEquals(
      simAws.stepFunctions().inspection().attempts(described.executionArn),
      [
        { stateName: "Check", error: "States.HeartbeatTimeout" },
        { stateName: "Check", error: "States.HeartbeatTimeout" },
        { stateName: "Compensate" },
      ],
    );
  });

  it("gives up on a function that never answers", async () => {
    // Given a function still running when its task's time is up, on a clock it
    // moves on itself.
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });

    await statesTaskFunctionFactory.make(
      {
        handler: async (): Promise<never> => {
          await simAws.clock().advanceBy({ seconds: 30 });

          return await Promise.withResolvers<never>().promise;
        },
      },
      simAws,
    );

    // When a workflow runs it.
    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke",
          Parameters: { FunctionName: "check-enrolment" },
          TimeoutSeconds: 20,
          End: true,
        },
      },
      simAws,
    );

    // Then the execution carried on without it.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(described.error, "States.Timeout");
  });
});
