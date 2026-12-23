import {
  assertArrayEquals,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionRoleFactory } from "../../../test/stepfunctions/states-execution-role.factory.js";
import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import { statesMachineFactory } from "../../../test/stepfunctions/states-machine.factory.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import { SimAws } from "../aws/sim-aws.js";

describe("Stopping and listing Step Functions executions", () => {
  function aStoppedClock(): SimAws {
    return new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });
  }

  const waiting = { Type: "Wait", Seconds: 60, End: true };

  /**
   * A state machine that waits where its input says to, and finishes at once
   * otherwise.
   */
  async function aMachineHoldingOnRequest(simAws: SimAws): Promise<string> {
    return await statesMachineFactory.make(
      {
        states: {
          Check: {
            Type: "Choice",
            Choices: [{ Variable: "$.hold", IsPresent: true, Next: "Hold" }],
            Default: "Done",
          },
          Hold: waiting,
          Done: { Type: "Succeed" },
        },
      },
      simAws,
    );
  }

  it("stops an execution where it stands", async () => {
    // Given an execution waiting on the clock.
    const simAws = aStoppedClock();
    const executionArn = await statesExecutionFactory.make(
      { state: waiting },
      simAws,
    );
    const stepFunctions = simAws.stepFunctions();

    // When a caller stops it, and the clock passes what it waited for.
    await simAws.clock().advanceBy({ seconds: 20 });

    const stopped = await stepFunctions.stopExecution({
      input: { executionArn, error: "Withdrawn", cause: "Wei left" },
    });

    await simAws.clock().advanceBy({ minutes: 5 });

    // Then it stays stopped, with what the caller said about it.
    const described = await stepFunctions.describeExecution({
      input: { executionArn },
    });

    assertIdentical(stopped.stopDate.toISOString(), "2026-07-26T09:00:20.000Z");
    assertIdentical(described.status, "ABORTED");
    assertIdentical(described.error, "Withdrawn");
    assertIdentical(described.cause, "Wei left");
    assertUndefined(described.output);
  });

  it("leaves an execution that had already ended as it was", async () => {
    // Given an execution that has finished.
    const simAws = aStoppedClock();
    const executionArn = await statesExecutionFactory.make({}, simAws);

    await simAws.clock().advanceBy({ minutes: 1 });

    // When a caller stops it.
    const stopped = await simAws
      .stepFunctions()
      .stopExecution({ input: { executionArn } });

    // Then it is answered with when the execution ended.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(stopped.stopDate.toISOString(), "2026-07-26T09:00:00.000Z");
    assertIdentical(described.status, "SUCCEEDED");
  });

  it("stops the branches of a Parallel state too", async () => {
    // Given an execution whose branches are waiting on the clock.
    const simAws = aStoppedClock();
    const branch = { StartAt: "Hold", States: { Hold: waiting } };
    const executionArn = await statesExecutionFactory.make(
      { state: { Type: "Parallel", Branches: [branch, branch], End: true } },
      simAws,
    );

    // When it is stopped and the clock passes their wait.
    await simAws.stepFunctions().stopExecution({ input: { executionArn } });
    await simAws.clock().advanceBy({ minutes: 5 });

    // Then nothing brings it back.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(described.status, "ABORTED");
  });

  it("takes the timeout off the clock when the execution finishes", async () => {
    // Given a state machine that finishes at once, with time to spare.
    const simAws = aStoppedClock();
    const { stateMachineArn } = await simAws
      .stepFunctions()
      .createStateMachine({
        input: {
          name: "Enrolment",
          roleArn: await statesExecutionRoleFactory.make({}, simAws),
          definition: JSON.stringify({
            StartAt: "Done",
            TimeoutSeconds: 30,
            States: { Done: { Type: "Succeed" } },
          }),
        },
      });
    const { executionArn } = await simAws
      .stepFunctions()
      .startExecution({ input: { stateMachineArn } });

    // When the clock passes the timeout.
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the execution is still one that succeeded.
    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(described.status, "SUCCEEDED");
    assertUndefined(described.error);
  });

  it("authorizes stopping against the execution", async () => {
    // Given a role allowed nothing.
    const simAws = aStoppedClock();
    const executionArn = await statesExecutionFactory.make(
      { state: waiting },
      simAws,
    );
    const roleArn = await statesExecutionRoleFactory.make(
      { roleName: "OperatorRole", statements: [] },
      simAws,
    );

    // When it stops the execution.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .stepFunctions()
        .stopExecution(
          { input: { executionArn } },
          { caller: { kind: "arn", arn: roleArn } },
        ),
    );

    // Then it is denied, naming the action and the execution.
    assertStringIncludes(error.message, "states:StopExecution");
    assertStringIncludes(error.message, executionArn);
  });

  it("times out an execution past the state machine's TimeoutSeconds", async () => {
    // Given a state machine that gives an execution half a minute.
    const simAws = aStoppedClock();
    const stepFunctions = simAws.stepFunctions();
    const { stateMachineArn } = await stepFunctions.createStateMachine({
      input: {
        name: "Hurried",
        roleArn: await statesExecutionRoleFactory.make({}, simAws),
        definition: JSON.stringify({
          StartAt: "Hold",
          TimeoutSeconds: 30,
          States: { Hold: waiting },
        }),
      },
    });
    const { executionArn } = await stepFunctions.startExecution({
      input: { stateMachineArn },
    });

    // When the clock passes that and the wait after it.
    await simAws.clock().advanceBy({ minutes: 5 });

    // Then the execution ended when its time ran out.
    const described = await stepFunctions.describeExecution({
      input: { executionArn },
    });

    assertIdentical(described.status, "TIMED_OUT");
    assertIdentical(described.error, "States.Timeout");
    assertIdentical(
      described.stopDate?.toISOString(),
      "2026-07-26T09:00:30.000Z",
    );
  });

  it("refuses a state machine timeout that is no number of seconds", async () => {
    // Given a definition with a timeout written as text.
    const simAws = aStoppedClock();

    // When it is created.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.stepFunctions().createStateMachine({
        input: {
          name: "Hurried",
          roleArn: "arn:aws:iam::123456789012:role/WorkflowRole",
          definition: JSON.stringify({
            StartAt: "Done",
            TimeoutSeconds: "30",
            States: { Done: { Type: "Succeed" } },
          }),
        },
      }),
    );

    // Then it is refused, naming the field.
    assertStringIncludes(error.message, "TimeoutSeconds");
  });

  it("lists executions a page at a time, the latest first", async () => {
    // Given three executions of a state machine, the last still running.
    const simAws = aStoppedClock();
    const stepFunctions = simAws.stepFunctions();
    const stateMachineArn = await aMachineHoldingOnRequest(simAws);

    await stepFunctions.startExecution({ input: { stateMachineArn } });
    await stepFunctions.startExecution({ input: { stateMachineArn } });
    await stepFunctions.startExecution({
      input: { stateMachineArn, input: '{"hold":true}' },
    });

    // When they are listed two at a time.
    const first = await stepFunctions.listExecutions({
      input: { stateMachineArn, maxResults: 2 },
    });
    const second = await stepFunctions.listExecutions({
      input: { stateMachineArn, maxResults: 2, nextToken: first.nextToken },
    });

    // Then the pages hold all three, with the running one at the front.
    assertIdentical(
      [...first.executions, ...second.executions]
        .map(({ name, status }) => `${name} ${status}`)
        .join(", "),
      "execution-3 RUNNING, execution-2 SUCCEEDED, execution-1 SUCCEEDED",
    );
    assertUndefined(second.nextToken);
  });

  it("lists the executions in one status", async () => {
    // Given one execution finished and one running.
    const simAws = aStoppedClock();
    const stepFunctions = simAws.stepFunctions();
    const stateMachineArn = await aMachineHoldingOnRequest(simAws);

    await stepFunctions.startExecution({ input: { stateMachineArn } });
    await stepFunctions.startExecution({
      input: { stateMachineArn, input: '{"hold":true}' },
    });

    // When the running ones are listed.
    const listed = await stepFunctions.listExecutions({
      input: { stateMachineArn, statusFilter: "RUNNING" },
    });

    // Then only that one is there.
    assertArrayEquals(
      listed.executions.map(({ name }) => name),
      ["execution-2"],
    );
  });

  it("refuses a listing it cannot make, by name", async () => {
    // Given a state machine.
    const simAws = aStoppedClock();
    const stateMachineArn = await aMachineHoldingOnRequest(simAws);

    // When each listing is asked for.
    const refusals = await Promise.all(
      [
        { statusFilter: "PAUSED" },
        { maxResults: 1001 },
        { nextToken: "unheard-of" },
      ].map(async (input) =>
        assertThrowsErrorAsync(async () =>
          simAws
            .stepFunctions()
            .listExecutions({ input: { stateMachineArn, ...input } }),
        ),
      ),
    );

    // Then each is refused.
    assertArrayEquals(
      refusals.map(({ name }) => name),
      ["ValidationException", "ValidationException", "ValidationException"],
    );
  });
});
