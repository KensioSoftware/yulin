import type {
  JSONObject,
  JSONValue,
} from "../../../../util/type-guard/json.js";
import type { SimStatesExecution } from "../../execution/sim-states-execution.js";
import type { SimStatesTaskAnswer } from "../hold/sim-states-task-answer.js";
import type { SimStatesTaskRequest } from "../sim-states-task-target.js";
import { simStatesBestEffort } from "./sim-states-best-effort.js";
import {
  simStatesJobMember,
  type SimStatesJob,
  simStatesJobFailure,
} from "./sim-states-job.js";

/**
 * How the finished execution's output reads in the task's result.
 *
 * `states:startExecution.sync` answers with the string `DescribeExecution`
 * does, and `states:startExecution.sync:2` with the JSON inside it.
 */
export type SimStatesNestedOutput = "string" | "json";

/**
 * An execution of another state machine, which the task waits for.
 */
export class SimStatesExecutionJob implements SimStatesJob {
  readonly #output: SimStatesNestedOutput;

  constructor(output: SimStatesNestedOutput) {
    this.#output = output;
  }

  async follow(
    started: JSONValue,
    request: SimStatesTaskRequest,
  ): Promise<void> {
    const { caller, hold, scope, simAws } = request;
    const stepFunctions = simAws
      .accountRegionScope(scope.accountId, scope.regionName)
      .stepFunctions();
    const executionArn = simStatesJobMember(started, "ExecutionArn");
    const execution = stepFunctions.findExecution(executionArn);

    hold.jobs.add(async () => {
      await simStatesBestEffort(async () =>
        stepFunctions.stopExecution({ input: { executionArn } }, { caller }),
      );
    });

    await execution?.ending.whenEnded(async () => {
      await hold.settle(this.#answer(execution));
    });
  }

  #answer(execution: SimStatesExecution): SimStatesTaskAnswer {
    const described = this.#described(execution);

    return execution.status === "SUCCEEDED"
      ? { kind: "answered", result: described }
      : simStatesJobFailure(described);
  }

  /**
   * The execution as `DescribeExecution` answers with it, under the capitals
   * Amazon States Language writes the fields in.
   */
  #described(execution: SimStatesExecution): JSONObject {
    const { cause, error, output, stopDate } = execution;

    return {
      ExecutionArn: execution.arn,
      Input: JSON.stringify(execution.input),
      InputDetails: { Included: true },
      Name: execution.name,
      ...(output !== undefined && {
        Output: this.#output === "json" ? output : JSON.stringify(output),
        OutputDetails: { Included: true },
      }),
      ...(error !== undefined && { Error: error }),
      ...(cause !== undefined && { Cause: cause }),
      StartDate: execution.startDate.toISOString(),
      StateMachineArn: execution.stateMachineArn,
      Status: execution.status,
      ...(stopDate !== undefined && { StopDate: stopDate.toISOString() }),
    };
  }
}
