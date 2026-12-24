import {
  assertArrayEquals,
  assertIdentical,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesMachineFactory } from "../../../test/stepfunctions/states-machine.factory.js";
import { SimFixedClock } from "../../util/clock/sim-clock.js";
import { SimAws } from "../aws/sim-aws.js";

describe("Listing Step Functions executions", () => {
  function aStoppedClock(): SimAws {
    return new SimAws({
      clock: new SimFixedClock(new Date("2026-07-26T09:00:00.000Z")),
    });
  }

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
          Hold: { Type: "Wait", Seconds: 60, End: true },
          Done: { Type: "Succeed" },
        },
      },
      simAws,
    );
  }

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

  it("carries on from a token whose execution has since ended", async () => {
    // Given three running executions, and a first page of them.
    const simAws = aStoppedClock();
    const stepFunctions = simAws.stepFunctions();
    const stateMachineArn = await aMachineHoldingOnRequest(simAws);
    const running = {
      stateMachineArn,
      statusFilter: "RUNNING",
      maxResults: 1,
    } as const;
    const start = { stateMachineArn, input: '{"hold":true}' };

    await stepFunctions.startExecution({ input: start });
    const second = await stepFunctions.startExecution({ input: start });
    await stepFunctions.startExecution({ input: start });
    const { nextToken } = await stepFunctions.listExecutions({
      input: running,
    });

    // When the next one ends before the next page is asked for.
    await stepFunctions.stopExecution({
      input: { executionArn: second.executionArn },
    });

    const page = await stepFunctions.listExecutions({
      input: { ...running, nextToken },
    });

    // Then the page starts from the running one after it.
    assertArrayEquals(
      page.executions.map(({ name }) => name),
      ["execution-1"],
    );
    assertUndefined(page.nextToken);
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
