import { SFNClient, SendTaskSuccessCommand } from "@aws-sdk/client-sfn";
import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionRoleFactory } from "../../../test/stepfunctions/states-execution-role.factory.js";
import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import { statesTaskFunctionFactory } from "../../../test/stepfunctions/states-task-function.factory.js";
import { SimSdk } from "../../sdk/index.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";

describe("A Task state waiting for its token", () => {
  interface WaitingTask {
    readonly simAws: SimAws;
    readonly executionArn: string;

    /** Every token handed out so far, in order. */
    readonly tokens: readonly string[];
  }

  /**
   * An execution whose task has sent its token to a function and is waiting
   * for it to come back.
   */
  async function givenAWaitingTask(
    fields: JSONObject = {},
  ): Promise<WaitingTask> {
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });
    const tokens: string[] = [];

    await statesTaskFunctionFactory.make(
      {
        handler: (event: unknown): string => {
          tokens.push((event as { token: string }).token);

          return "thrown away";
        },
      },
      simAws,
    );

    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
          Parameters: {
            FunctionName: "check-enrolment",
            Payload: { "token.$": "$$.Task.Token" },
          },
          ResultPath: "$.decision",
          Next: "Record",
          ...fields,
        },
        states: { Record: { Type: "Pass", End: true } },
      },
      simAws,
    );

    return { simAws, executionArn, tokens };
  }

  async function described(
    waiting: WaitingTask,
  ): Promise<SimDescribeExecutionCommandOutput> {
    return await waiting.simAws.stepFunctions().describeExecution({
      input: { executionArn: waiting.executionArn },
    });
  }

  async function assertDescribed(
    waiting: WaitingTask,
    expected: { readonly status?: string; readonly error?: string },
  ): Promise<void> {
    const { error, status } = await described(waiting);

    assertIdentical(status, expected.status ?? status);
    assertIdentical(error, expected.error ?? error);
  }

  function firstToken(waiting: WaitingTask): string {
    const [token] = waiting.tokens;

    assertNonNullable(token, "The task handed out a token");

    return token;
  }

  it("carries on with the output the token came back with", async () => {
    // Given an execution waiting for a decision.
    const waiting = await givenAWaitingTask();

    await assertDescribed(waiting, { status: "RUNNING" });

    // When the decision is sent through an intercepted SDK client.
    using simSdk = new SimSdk({ simAws: waiting.simAws });
    simSdk.intercept(SFNClient);

    // The client names the Region the execution is in, whatever Region the
    // machine running the test is configured for.
    await new SFNClient({ region: "us-east-1" }).send(
      new SendTaskSuccessCommand({
        taskToken: firstToken(waiting),
        output: '{"approved":true}',
      }),
    );

    // Then the execution has finished with it by the time the call answers.
    const finished = await described(waiting);

    assertIdentical(finished.status, "SUCCEEDED");
    assertObjectEquals(JSON.parse(finished.output ?? "{}") as JSONObject, {
      student: "Wei",
      decision: { approved: true },
    });
  });

  it("fails with the error the token came back with", async () => {
    // Given an execution waiting for a decision.
    const waiting = await givenAWaitingTask();

    // When the decision is a refusal.
    await waiting.simAws.stepFunctions().sendTaskFailure({
      input: {
        taskToken: firstToken(waiting),
        error: "Declined",
        cause: "No places left",
      },
    });

    // Then the execution failed with it.
    const failed = await described(waiting);

    assertIdentical(failed.status, "FAILED");
    assertIdentical(failed.error, "Declined");
    assertIdentical(failed.cause, "No places left");
  });

  it("hands out another token for a retried attempt", async () => {
    // Given a task that tries again once.
    const waiting = await givenAWaitingTask({
      Retry: [{ ErrorEquals: ["States.ALL"], MaxAttempts: 1 }],
    });
    const stepFunctions = waiting.simAws.stepFunctions();
    const first = firstToken(waiting);

    // When the first attempt fails without naming an error, and the clock
    // reaches the second.
    await stepFunctions.sendTaskFailure({ input: { taskToken: first } });
    await waiting.simAws.clock().advanceBy({ seconds: 5 });

    // Then the second has a token of its own, and the first is spent.
    const [, second] = waiting.tokens;

    assertNonNullable(second);

    const error = await assertThrowsErrorAsync(async () =>
      stepFunctions.sendTaskSuccess({
        input: { taskToken: first, output: "{}" },
      }),
    );

    assertIdentical(error.name, "TaskTimedOut");

    await stepFunctions.sendTaskSuccess({
      input: { taskToken: second, output: "1" },
    });

    await assertDescribed(waiting, { status: "SUCCEEDED" });
  });

  it("starts the heartbeat again and leaves the timeout running", async () => {
    // Given a task that needs a heartbeat every thirty seconds and has a
    // minute in all.
    const waiting = await givenAWaitingTask({
      HeartbeatSeconds: 30,
      TimeoutSeconds: 60,
    });
    const clock = waiting.simAws.clock();
    const heartbeat = {
      input: { taskToken: firstToken(waiting) },
    };

    // When a heartbeat arrives every twenty seconds.
    await clock.advanceBy({ seconds: 20 });
    await waiting.simAws.stepFunctions().sendTaskHeartbeat(heartbeat);
    await clock.advanceBy({ seconds: 20 });
    await waiting.simAws.stepFunctions().sendTaskHeartbeat(heartbeat);

    // Then the task outlives its first heartbeat and still times out.
    await assertDescribed(waiting, { status: "RUNNING" });

    await clock.advanceBy({ seconds: 20 });

    await assertDescribed(waiting, { error: "States.Timeout" });
  });

  it("refuses a request it cannot take, by the name AWS gives it", async () => {
    // Given an execution waiting for a decision.
    const waiting = await givenAWaitingTask();
    const stepFunctions = waiting.simAws.stepFunctions();
    const taskToken = firstToken(waiting);

    // When each request is sent.
    const requests = [
      { output: "{}" },
      { taskToken: "unheard-of", output: "{}" },
      { taskToken },
      { taskToken, output: "approved" },
      { taskToken, output: JSON.stringify("x".repeat(262_144)) },
    ];
    const refusals = await Promise.all(
      requests.map(async (input) =>
        assertThrowsErrorAsync(async () =>
          stepFunctions.sendTaskSuccess({ input }),
        ),
      ),
    );

    // Then each is refused by name.
    assertArrayEquals(
      refusals.map(({ name }) => name),
      [
        "ValidationException",
        "InvalidToken",
        "ValidationException",
        "InvalidOutput",
        "ValidationException",
      ],
    );

    // And the task is still waiting.
    await assertDescribed(waiting, { status: "RUNNING" });
  });

  it("refuses an error or a cause that is too long", async () => {
    // Given an execution waiting for a decision.
    const waiting = await givenAWaitingTask();
    const stepFunctions = waiting.simAws.stepFunctions();
    const taskToken = firstToken(waiting);

    // When the task is failed with each field one character over its limit.
    const refusals = await Promise.all(
      [{ error: "x".repeat(257) }, { cause: "x".repeat(32_769) }].map(
        async (fields) =>
          assertThrowsErrorAsync(async () =>
            stepFunctions.sendTaskFailure({ input: { taskToken, ...fields } }),
          ),
      ),
    );

    // Then each is refused.
    assertArrayEquals(
      refusals.map(({ name }) => name),
      ["ValidationException", "ValidationException"],
    );

    // And the token still answers, with fields at their limits.
    await stepFunctions.sendTaskFailure({
      input: {
        taskToken,
        error: "x".repeat(256),
        cause: "x".repeat(32_768),
      },
    });
    await assertDescribed(waiting, { status: "FAILED" });
  });

  it("authorizes the caller against the state machine", async () => {
    // Given a role allowed nothing.
    const waiting = await givenAWaitingTask();
    const roleArn = await statesExecutionRoleFactory.make(
      { roleName: "ApproverRole", statements: [] },
      waiting.simAws,
    );

    // When it answers for the task.
    const error = await assertThrowsErrorAsync(async () =>
      waiting.simAws
        .stepFunctions()
        .sendTaskSuccess(
          { input: { taskToken: firstToken(waiting), output: "{}" } },
          { caller: { kind: "arn", arn: roleArn } },
        ),
    );

    // Then it is denied, naming the action and the state machine.
    assertStringIncludes(error.message, "states:SendTaskSuccess");
    assertStringIncludes(error.message, ":stateMachine:Enrolment");
  });

  it("fails a task whose call was refused", async () => {
    // Given a task whose function is not there to take the token.
    const simAws = new SimAws();

    // When it runs.
    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
          Parameters: { FunctionName: "absent" },
          End: true,
        },
      },
      simAws,
    );

    // Then the task fails without waiting.
    const failed = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(failed.status, "FAILED");
  });

  it("fails where the answer cannot be shaped into an output", async () => {
    // Given a task that selects a field out of its answer.
    const waiting = await givenAWaitingTask({
      ResultSelector: { "by.$": "$.approver" },
    });

    // When the answer has no such field.
    await waiting.simAws.stepFunctions().sendTaskSuccess({
      input: { taskToken: firstToken(waiting), output: "{}" },
    });

    // Then the execution failed, and the sender heard nothing of it.
    await assertDescribed(waiting, { status: "FAILED" });
  });
});
