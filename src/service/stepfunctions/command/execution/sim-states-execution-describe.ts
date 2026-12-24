import type { SimStatesExecutionStore } from "../../execution/sim-states-execution-store.js";
import type {
  SimDescribeExecutionCommand,
  SimDescribeExecutionCommandOutput,
} from "./execution.command.js";
import { requireSimStatesExecution } from "./sim-states-execution-lookup.js";
import { simStatesExecutionView } from "./sim-states-execution-view.js";

/**
 * The command that reads an execution back.
 */
export class SimStatesExecutionDescribe {
  readonly #executions: SimStatesExecutionStore;

  constructor(executions: SimStatesExecutionStore) {
    this.#executions = executions;
  }

  handle(
    command: SimDescribeExecutionCommand,
  ): SimDescribeExecutionCommandOutput {
    return simStatesExecutionView(
      requireSimStatesExecution(
        this.#executions,
        command.input.executionArn,
        "DescribeExecution",
      ),
    );
  }
}
