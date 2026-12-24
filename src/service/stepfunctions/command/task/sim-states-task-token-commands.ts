import { checkSimStatesFailureFields } from "../sim-states-failure-fields.js";
import type { SimStepFunctionsRequestOptions } from "../sim-step-functions-request-options.js";
import { readSimStatesTaskOutput } from "./sim-states-task-output.js";
import type { SimStatesTaskTokenLookup } from "./sim-states-task-token-lookup.js";
import type * as commands from "./task-token.command.js";

/**
 * The commands that answer a task waiting for its token.
 *
 * Each one is authorized against the state machine the token belongs to. That
 * is the resource CDK's `grantTaskResponse` writes a policy for.
 */
export class SimStatesTaskTokenCommands {
  readonly #lookup: SimStatesTaskTokenLookup;

  constructor(lookup: SimStatesTaskTokenLookup) {
    this.#lookup = lookup;
  }

  /**
   * End the task with a result, and run the execution on from it.
   */
  async success(
    command: commands.SimSendTaskSuccessCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<commands.SimSendTaskCommandOutput> {
    const { output, taskToken } = command.input;
    const hold = this.#lookup.open("SendTaskSuccess", taskToken, options);

    await hold.settle({
      kind: "answered",
      result: readSimStatesTaskOutput(output),
    });

    return {};
  }

  /**
   * End the task with an error, for its `Retry` and `Catch` to match.
   */
  async failure(
    command: commands.SimSendTaskFailureCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<commands.SimSendTaskCommandOutput> {
    const { cause, error = "States.TaskFailed", taskToken } = command.input;

    checkSimStatesFailureFields({ error, cause });

    const hold = this.#lookup.open("SendTaskFailure", taskToken, options);

    await hold.settle({
      kind: "failed",
      error,
      cause,
    });

    return {};
  }

  /**
   * Say the task is still being worked on.
   *
   * This starts `HeartbeatSeconds` again and leaves `TimeoutSeconds` running.
   */
  heartbeat(
    command: commands.SimSendTaskHeartbeatCommand,
    options?: SimStepFunctionsRequestOptions,
  ): commands.SimSendTaskCommandOutput {
    this.#lookup
      .open("SendTaskHeartbeat", command.input.taskToken, options)
      .timers.heartbeat();

    return {};
  }
}
