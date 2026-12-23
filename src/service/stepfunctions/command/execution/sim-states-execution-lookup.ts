import {
  SimStatesExecutionNotFound,
  SimStatesInvalidRequest,
} from "../../error/sim-step-functions.error.js";
import type { SimStatesExecutionStore } from "../../execution/sim-states-execution-store.js";
import type { SimStatesExecution } from "../../execution/sim-states-execution.js";

/**
 * Find the execution a request's ARN names, or say why it could not be.
 */
export function requireSimStatesExecution(
  executions: SimStatesExecutionStore,
  executionArn: string | undefined,
  commandName: string,
): SimStatesExecution {
  if (executionArn === undefined) {
    throw new SimStatesInvalidRequest(`${commandName} needs an executionArn.`);
  }

  const execution = executions.find(executionArn);

  if (execution === undefined) {
    throw new SimStatesExecutionNotFound(
      `${executionArn} is not a simulated execution in this Account and Region.`,
    );
  }

  return execution;
}
