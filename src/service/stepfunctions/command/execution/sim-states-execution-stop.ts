import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimStatesExecutionStore } from "../../execution/sim-states-execution-store.js";
import { checkSimStatesFailureFields } from "../sim-states-failure-fields.js";
import type {
  SimStopExecutionCommand,
  SimStopExecutionCommandOutput,
} from "./execution.command.js";
import { requireSimStatesExecution } from "./sim-states-execution-lookup.js";

interface SimStatesExecutionStopProperties {
  readonly executions: SimStatesExecutionStore;
  readonly background: BackgroundScheduler;
}

/**
 * The command that stops an execution.
 */
export class SimStatesExecutionStop {
  readonly #executions: SimStatesExecutionStore;
  readonly #background: BackgroundScheduler;

  constructor(properties: SimStatesExecutionStopProperties) {
    this.#executions = properties.executions;
    this.#background = properties.background;
  }

  /**
   * Stop an execution where it stands.
   *
   * What it had scheduled on the clock finds an execution that has stopped. An
   * execution that had already ended stays as it ended.
   */
  async handle(
    command: SimStopExecutionCommand,
  ): Promise<SimStopExecutionCommandOutput> {
    const { cause, error, executionArn } = command.input;

    checkSimStatesFailureFields({ error, cause });

    const execution = requireSimStatesExecution(
      this.#executions,
      executionArn,
      "StopExecution",
    );
    const now = this.#background.now();

    execution.cutShort({ status: "ABORTED", at: now, error, cause });
    await execution.ending.tell();

    return { stopDate: execution.stopDate ?? now };
  }
}
